# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Time the two history handlers on identical rows using Plane's authenticated client."""

from statistics import median
from time import perf_counter_ns
from unittest.mock import patch

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from plane.app.views.issue.activity import IssueActivityEndpoint
from plane.db.models import (
    FileAsset,
    Issue,
    IssueActivity,
    IssueComment,
    Project,
    ProjectMember,
    State,
    User,
    WorkspaceMember,
)

CASES = [
    # Images, activity count, comment count. Request the merged response when both are nonzero.
    ("none", 0, 0),
    ("none", 1, 0),
    ("none", 10, 0),
    ("none", 100, 0),
    ("none", 0, 20),
    ("one-avatar", 100, 0),
    ("logo", 100, 0),
    ("cover", 100, 0),
    ("avatars", 100, 0),
    ("all", 1, 0),
    ("all", 10, 0),
    ("all", 100, 0),
    ("all", 0, 1),
    ("all", 0, 20),
    ("all", 0, 100),
    ("all", 100, 20),
]


def image(kind, **owner):
    return FileAsset.objects.create(
        entity_type=kind,
        asset=f"images/{kind}.png",
        attributes={"type": "image/png", "size": 1024},
        is_uploaded=True,
        size=1024,
        storage_metadata={"ContentType": "image/png", "ContentLength": 1024},
        **owner,
    )


@pytest.mark.django_db
@pytest.mark.parametrize("images,activities,comments", CASES)
def test_history(session_client, workspace, create_user, preview_get, images, activities, comments):
    project = Project.objects.create(name="Release", identifier="REL", workspace=workspace)
    state = State.objects.create(name="Todo", project=project, group="backlog", default=True)
    issue = Issue.objects.create(name="Write release notes", project=project, state=state)
    authors = [create_user]
    for i in range(3):
        author = User.objects.create(username=f"writer{i}", email=f"writer{i}@example.org")
        WorkspaceMember.objects.create(workspace=workspace, member=author, role=15)
        authors.append(author)
    kinds = FileAsset.EntityTypeContext
    for actor in authors:
        ProjectMember.objects.create(project=project, member=actor, role=20 if actor == create_user else 15)
        if images in ("all", "avatars") or (images == "one-avatar" and actor == create_user):
            actor.avatar_asset = image(kinds.USER_AVATAR, user=actor)
            actor.save(update_fields=["avatar_asset"])
    if images in ("all", "logo"):
        workspace.logo_asset = image(kinds.WORKSPACE_LOGO, workspace=workspace)
        workspace.save(update_fields=["logo_asset"])
    if images in ("all", "cover"):
        project.cover_image_asset = image(kinds.PROJECT_COVER, workspace=workspace, project=project)
        project.save(update_fields=["cover_image_asset"])

    for i in range(activities):
        IssueActivity.objects.create(
            issue=issue, actor=authors[i % 4], project=project, field="priority", verb="updated", new_value="high"
        )
    for i in range(comments):
        IssueComment.objects.create(
            issue=issue, actor=authors[i % 4], project=project, comment_html=f"<p>Update {i}</p>"
        )

    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/{issue.id}/history/"
    params = {} if activities and comments else {"activity_type": "issue-comment" if comments else "issue-property"}
    methods = {"base": preview_get, "patch": IssueActivityEndpoint.get}
    expected = None
    counts = {}
    times = {name: [] for name in methods}

    for name, method in methods.items():
        with patch.object(IssueActivityEndpoint, "get", method), CaptureQueriesContext(connection) as sql:
            response = session_client.get(url, params)
        assert response.status_code == 200 and len(response.json()) == activities + comments
        if expected is None:
            expected = response.content
        assert response.content == expected
        counts[name] = len(sql), sum('FROM "file_assets"' in query["sql"] for query in sql)

    batches = {"none": 0, "all": 3}.get(images, 1)
    expected_reads = (activities + comments) * batches
    if images == "one-avatar":
        expected_reads = (activities + 3) // 4
    assert counts["base"][1] == expected_reads
    assert counts["patch"][1] == batches
    assert counts["base"][0] - counts["patch"][0] == expected_reads - batches

    for i in range(23):
        for name in methods if i % 2 == 0 else reversed(methods):
            with patch.object(IssueActivityEndpoint, "get", methods[name]):
                start = perf_counter_ns()
                response = session_client.get(url, params)
                elapsed = perf_counter_ns() - start
            assert response.status_code == 200 and response.content == expected
            if i >= 3:
                times[name].append(round(elapsed / 1e6, 3))

    for name in methods:
        row = (images, activities, comments, name, *counts[name], len(expected), round(median(times[name]), 3))
        print("\nHISTORY", *row, *times[name])
