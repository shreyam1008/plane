# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Exercise mixed history rows, incremental reads, and the existing nested serializers."""

import gzip
import json
from unittest.mock import patch

import pytest
from django.utils import timezone

from plane.app.views.issue.activity import IssueActivityEndpoint
from plane.db.models import (
    CommentReaction,
    FileAsset,
    Intake,
    IntakeIssue,
    Issue,
    IssueActivity,
    IssueComment,
    Project,
    ProjectMember,
    User,
)


@pytest.mark.django_db
@pytest.mark.parametrize("images", ["uploaded", "legacy", "empty"])
@pytest.mark.parametrize("state", ["normal", "archived", "intake"])
@pytest.mark.parametrize("kind", ["issue-property", "issue-comment", "merged"])
def test_parity(session_client, workspace, create_user, preview_get, images, state, kind):
    project = Project.objects.create(name="Design", identifier="DS", workspace=workspace, intake_view=True)
    ProjectMember.objects.create(member=create_user, role=20, project=project)
    issue = Issue.objects.create(
        name="Milestone",
        project=project,
        description_json={"title": "A & B"},
        description_html="<p>A &amp; B</p>",
        archived_at=timezone.now().date() if state == "archived" else None,
    )
    source = {"source": "IN_APP", "source_email": "support@example.org", "extra": {"key": "value"}}
    if state == "intake":
        intake = Intake.objects.create(name="Inbox", project=project)
        IntakeIssue.objects.create(intake=intake, project=project, issue=issue, **source)

    def image(kind, **owner):
        return FileAsset.objects.create(entity_type=kind, asset=f"{kind}.png", is_uploaded=True, **owner)

    other = User.objects.create(username="other", email="other@example.org")
    legacy = User.objects.create(username="legacy", email="old@example.org", avatar="https://example.org/avatar.png")
    if images != "empty":
        create_user.avatar = "https://example.org/first.png"
        project.cover_image = "https://example.org/cover.png"
        workspace.logo = "https://example.org/logo.png"
    if images == "uploaded":
        kinds = FileAsset.EntityTypeContext
        for user in (create_user, other):
            user.avatar_asset = image(kinds.USER_AVATAR, user=user)
        project.cover_image_asset = image(kinds.PROJECT_COVER, project=project, workspace=workspace)
        workspace.logo_asset = image(kinds.WORKSPACE_LOGO, workspace=workspace)
    create_user.save()
    other.save()
    project.save()
    workspace.save()

    expected = []
    for actor in (None, create_user, other, legacy, create_user, None):
        fields = {"issue": issue, "project": project, "actor": actor}
        update = IssueActivity.objects.create(**fields, verb="updated", field="state")
        comment = IssueComment.objects.create(**fields, comment_html="<p>Progress!</p>")
        CommentReaction.objects.create(comment=comment, actor=other, project=project, reaction="fire")
        if kind != "issue-comment":
            expected.append(update)
        if kind != "issue-property":
            expected.append(comment)
    for field in ("draft", "comment", "vote", "reaction"):
        IssueActivity.objects.create(issue=issue, project=project, field=field)

    url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/{issue.id}/history/"
    params = {} if kind == "merged" else {"activity_type": kind}
    for offset in (0, 2, len(expected)):
        if offset:
            params["created_at__gt"] = expected[offset - 1].created_at.isoformat()
        with patch.object(IssueActivityEndpoint, "get", preview_get):
            baseline = session_client.get(url, params)
        result = session_client.get(url, params)
        compressed = session_client.get(url, params, HTTP_ACCEPT_ENCODING="gzip")
        assert baseline.status_code == result.status_code == compressed.status_code == 200
        assert baseline.content == result.content
        rows = json.loads(result.content)
        assert [row["id"] for row in rows] == [str(item.id) for item in expected[offset:]]
        if rows:
            assert compressed["Content-Encoding"] == "gzip"
            assert gzip.decompress(compressed.content) == baseline.content
        for item, row in zip(expected[offset:], rows, strict=True):
            if item.actor:
                assert row["actor_detail"]["avatar_url"] == item.actor.avatar_url
            else:
                assert row["actor_detail"] is None
            assert row["project_detail"]["cover_image_url"] == project.cover_image_url
            assert row["workspace_detail"]["logo_url"] == workspace.logo_url
            assert row["issue_detail"]["description_json"] == issue.description_json
            if isinstance(item, IssueComment):
                assert [r["display_name"] for r in row["comment_reactions"]] == [other.display_name]
            elif kind == "issue-property" and state == "intake":
                assert row["source_data"] == source
