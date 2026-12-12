# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

import hashlib
from statistics import median
from time import perf_counter
from unittest.mock import patch

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from plane.db.models import Issue, IssueAssignee, IssueLabel, Label, Project, ProjectMember, State


@pytest.mark.django_db
def test_list(workspace, create_user, api_key_client):
    project = Project.objects.create(workspace=workspace, name="Demo", identifier="EX", intake_view=True)
    ProjectMember.objects.create(workspace=workspace, project=project, member=create_user, role=20)
    state = State.objects.create(project=project, name="Todo", group="backlog", color="#111111")
    label = Label.objects.create(project=project, name="Red", color="#cc0000")
    endpoint = f"/api/v1/workspaces/{workspace.slug}/projects/{project.id}/work-items/"
    params = {"per_page": 20, "order_by": "-created_at"}
    size = 1000

    def item(i):
        raw = hashlib.shake_256(str(i).encode()).digest(4096)
        body = raw[:2048].hex()
        return Issue(
            name=f"Issue {i}",
            sequence_id=i,
            project=project,
            workspace=workspace,
            state=state,
            description_html=body,
            description_stripped=body,
            description_json={"text": body},
            description_binary=raw,
        )

    issues = Issue.objects.bulk_create([item(i) for i in range(1, size + 1)], batch_size=100)
    IssueLabel.objects.bulk_create(
        [IssueLabel(issue=i, label=label, project=project, workspace=workspace) for i in issues[::2]]
    )
    IssueAssignee.objects.bulk_create(
        [
            IssueAssignee(issue=i, assignee=create_user, project=project, workspace=workspace)
            for i in issues[::3]
        ]
    )

    cases = [(endpoint, params)]

    for url, params in cases:
        with (
            patch.object(Issue, "from_db", wraps=Issue.from_db) as loaded,
            CaptureQueriesContext(connection) as sql,
        ):
            response = api_key_client.get(url, params)
        print("loaded", loaded.call_count, "Issue instances")
        count = len(sql)
        assert count > 0
        assert response.status_code == 200
        data = response.json()
        assert len(data["results"]) == 20 and data["total_count"] == 1000
        times = []
        for step in range(11):
            start = perf_counter()
            response = api_key_client.get(url, params)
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
