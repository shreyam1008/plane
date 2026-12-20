# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Time individual history requests and the web client's pair over loopback HTTP."""

from concurrent.futures import ThreadPoolExecutor
from statistics import median
from time import perf_counter_ns
from unittest.mock import patch

import httpx
import pytest
from django.urls import reverse

from plane.app.views.issue.activity import IssueActivityEndpoint
from plane.db.models import FileAsset, Issue, IssueActivity, IssueComment, Project, ProjectMember


@pytest.mark.django_db(transaction=True)
@pytest.mark.usefixtures("setup_instance")
@pytest.mark.parametrize("images", ["none", "logo", "all"])
def test_live_history(plane_server, workspace, create_user, user_data, preview_get, images):
    project = Project.objects.create(name="Release", identifier="REL", workspace=workspace)
    ProjectMember.objects.create(project=project, member=create_user, role=20)
    issue = Issue.objects.create(name="Write release notes", project=project)

    def image(kind, **owner):
        return FileAsset.objects.create(entity_type=kind, asset=f"{kind}.png", is_uploaded=True, **owner)

    kinds = FileAsset.EntityTypeContext
    if images != "none":
        workspace.logo_asset = image(kinds.WORKSPACE_LOGO, workspace=workspace)
        workspace.save(update_fields=["logo_asset"])
    if images == "all":
        project.cover_image_asset = image(kinds.PROJECT_COVER, project=project, workspace=workspace)
        project.save(update_fields=["cover_image_asset"])
        create_user.avatar_asset = image(kinds.USER_AVATAR, user=create_user)
        create_user.save(update_fields=["avatar_asset"])
    for i in range(100):
        IssueActivity.objects.create(
            project=project, issue=issue, actor=create_user, field="priority", verb="updated", new_value="high"
        )
        if i % 5 == 0:
            IssueComment.objects.create(
                project=project, issue=issue, actor=create_user, comment_html=f"<p>Note {i}</p>"
            )

    with (
        httpx.Client(
            base_url=plane_server.url, trust_env=False, headers={"Accept-Encoding": "gzip"}, timeout=15
        ) as client,
        ThreadPoolExecutor(max_workers=2) as pool,
    ):
        token = client.get(reverse("get_csrf_token")).json()["csrf_token"]
        login = client.post(
            reverse("sign-in"),
            data={"email": user_data["email"], "password": user_data["password"], "csrfmiddlewaretoken": token},
        )
        assert login.status_code == 302 and "error_code" not in login.headers["Location"]
        url = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/{issue.id}/history/"
        methods = {"base": preview_get, "patch": IssueActivityEndpoint.get}
        sizes = {"issue-property": 100, "issue-comment": 20, "merged": 120}
        expected = {}

        def get(kind):
            return client.get(url, params={} if kind == "merged" else {"activity_type": kind})

        for kind in (*sizes, "concurrent"):
            modes = ("issue-property", "issue-comment") if kind == "concurrent" else (kind,)
            times = {name: [] for name in methods}
            for i in range(12):
                for name in methods if i % 2 == 0 else reversed(methods):
                    with patch.object(IssueActivityEndpoint, "get", methods[name]):
                        start = perf_counter_ns()
                        responses = list(pool.map(get, modes)) if kind == "concurrent" else [get(kind)]
                        elapsed = perf_counter_ns() - start
                    for mode, response in zip(modes, responses, strict=True):
                        assert response.status_code == 200 and response.headers["Content-Encoding"] == "gzip"
                        if mode not in expected:
                            expected[mode] = response.content
                            rows = response.json()
                            assert len(rows) == sizes[mode]
                            assert all(r["workspace_detail"]["logo_url"] == workspace.logo_url for r in rows)
                        assert response.content == expected[mode]
                    if i >= 2:
                        times[name].append(round(elapsed / 1e6, 3))
            size = sum(sizes[mode] for mode in modes)
            length = sum(len(expected[mode]) for mode in modes)
            for name, samples in times.items():
                print("\nLIVE", images, kind, size, name, length, round(median(samples), 3), *samples)
