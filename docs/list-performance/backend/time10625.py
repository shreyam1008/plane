# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from statistics import median
from time import perf_counter

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from plane.db.models import (
    Intake,
    IntakeIssue,
    Issue,
    IssueAssignee,
    IssueLabel,
    Label,
    Project,
    ProjectMember,
    State,
)


@pytest.mark.django_db
def test_list(workspace, create_user, api_key_client):
    project = Project.objects.create(workspace=workspace, name="Demo", identifier="EX", intake_view=True)
    ProjectMember.objects.create(workspace=workspace, project=project, member=create_user, role=20)

    state = State.objects.create(project=project, name="Todo", group="backlog", color="#222222")
    label = Label.objects.create(project=project, name="Red", color="#cc0000")
    intake = Intake.objects.create(name="Intake", project=project)
    for i in range(100):
        issue = Issue.objects.create(name=f"Ticket {i}", project=project, state=state, created_by=create_user)
        IntakeIssue.objects.create(intake=intake, issue=issue, project=project)
        if i % 2 == 0:
            IssueLabel.objects.create(project=project, issue=issue, label=label)
        if i % 3 == 0:
            IssueAssignee.objects.create(project=project, issue=issue, assignee=create_user)
    path = f"/api/v1/workspaces/{workspace.slug}/projects/{project.id}/intake-issues/"
    cases = [(path, {"per_page": n}) for n in (1, 10, 100)]
    cases.append((path, {"per_page": 100, "fields": "id,inbox"}))

    for url, params in cases:
        with CaptureQueriesContext(connection) as sql:
            response = api_key_client.get(url, params)
        count = len(sql)
        assert count > 0
        assert response.status_code == 200
        data = response.json()
        assert len(data["results"]) == params["per_page"]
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
