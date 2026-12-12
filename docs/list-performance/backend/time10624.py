# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

import hashlib
from statistics import median
from time import perf_counter

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from plane.db.models import Page, PageVersion, Project, ProjectMember, ProjectPage


@pytest.mark.django_db
def test_list(workspace, create_user, session_client):
    project = Project.objects.create(workspace=workspace, name="Demo", identifier="EX", intake_view=True)
    ProjectMember.objects.create(workspace=workspace, project=project, member=create_user, role=20)

    def content(i):
        text = "".join(hashlib.sha256(f"{i}/{j}".encode()).hexdigest() for j in range(256))
        return {
            "description_html": f"<p>{text}</p>",
            "description_json": {"text": text},
            "description_binary": bytes.fromhex(text),
        }

    for i in range(100):
        page = Page.objects.create(
            workspace=workspace, owned_by=create_user, name=f"Pg {i:03d}", **content(i)
        )
        ProjectPage.objects.create(workspace=workspace, project=project, page=page)
    for i in range(100):
        PageVersion.objects.create(workspace=workspace, owned_by=create_user, page=page, **content(i + 100))
    path = f"/api/workspaces/{workspace.slug}/projects/{project.id}/pages/"
    cases = [(path, {"order_by": "name"}), (f"{path}{page.id}/versions/", {})]

    for url, params in cases:
        with CaptureQueriesContext(connection) as sql:
            response = session_client.get(url, params)
        count = len(sql)
        assert count > 0
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 100
        times = []
        for step in range(11):
            start = perf_counter()
            response = session_client.get(url, params)
            elapsed = (perf_counter() - start) * 1000
            assert response.status_code == 200 and response.json() == data
            if step >= 2:
                times.append(elapsed)
        print(
            url.rstrip("/").split("/")[-1],
            params,
            count,
            "SQL",
            round(median(times), 2),
            "ms",
            len(times),
            "samples",
        )
