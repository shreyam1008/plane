# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""Replay the browser fixture's update callbacks against the app API in Plane's test DB."""

import json
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import pytest
from django.utils.timezone import now

from plane.db.models import Issue, Project, ProjectMember, State


@pytest.mark.contract
@pytest.mark.django_db
@pytest.mark.parametrize("version", ["before", "after"])
def test_drag_replay(workspace, create_user, api_client, version):
    project = Project.objects.create(workspace=workspace, name="Board", identifier="WEB")
    ProjectMember.objects.create(workspace=workspace, project=project, member=create_user, role=20)
    api_client.force_authenticate(user=create_user)
    path = f"/api/workspaces/{workspace.slug}/projects/{project.id}/issues/"
    states = {
        key: State.objects.create(project=project, name=key, group=group, color="#888888")
        for key, group in zip(("todo", "doing", "done"), ("unstarted", "started", "completed"), strict=True)
    }
    items = [Issue.objects.create(project=project, name=str(i), state=states["todo"]) for i in range(1, 8)]
    records = [json.loads(line) for line in Path(__file__).with_name(f"{version}.jsonl").read_text().splitlines()]
    cases = [case for case in records if "name" in case]
    assert len(cases) == records[-1]["total"]
    writes = correct = 0
    # Leave auth, validation, serialization, database and pagination intact. Stub deferred tasks.
    with (
        patch("plane.app.views.issue.base.issue_activity"),
        patch("plane.app.views.issue.base.model_activity"),
        patch("plane.app.views.issue.base.issue_description_version_task"),
        patch("plane.app.views.issue.base.recent_visited_task"),
        patch("plane.app.views.issue.base.base_host", return_value="http://testserver"),
    ):
        for case in cases:
            name = case["name"]
            twin = name.startswith("cross-swimlane")
            within = twin and name != "cross-swimlane"
            for i, item in enumerate(items, 1):
                item.state = states["done" if i > 5 else "doing" if i > 3 and not within else "todo"]
                item.priority = "low" if twin and i in (4, 5) else "high"
                item.created_at = now() - timedelta(days=i)
                item.sort_order = i * 65535
            Issue.objects.bulk_update(items, ["created_at", "state", "priority", "sort_order"])
            assert case["writes"] in (0, 1)
            if case["writes"]:
                data = case["payload"].copy()
                item = items[int(data["id"]) - 1]
                data.update(id=str(item.id), project_id=str(project.id))
                if "state_id" in data:
                    data["state_id"] = str(states[data["state_id"]].id)
                response = api_client.patch(f"{path}{item.id}/", data, format="json")
                assert response.status_code == 204, (name, response.content)
                writes += 1

            order = "-created_at" if "auto" in name else "sort_order"
            response = api_client.get(path, {"order_by": order})
            assert response.status_code == 200, (name, response.content)
            result = response.json()["results"]
            assert len(result) == 7
            for row in result:
                original = items[int(row["name"]) - 1]
                change = case.get("payload", {}) if row["name"] == str(case["from"]) else {}
                assert row["sort_order"] == change.get("sort_order", original.sort_order), name
                assert row["priority"] == change.get("priority", original.priority), name
            rows = [
                "".join(
                    row["name"]
                    for priority in ("high", "low")
                    for row in result
                    if row["state_id"] == str(state.id) and row["priority"] == priority
                )
                for state in states.values()
            ]
            assert rows == case["rows"], (name, rows, case["rows"])
            expected = case["expected"].split("/")
            correct += rows == [expected[0], expected[1] if len(expected) > 1 else "45", "67"]
            if name == "automatic":
                manual = api_client.get(path, {"order_by": "sort_order"}).json()["results"]
                assert "".join(row["name"] for row in manual) == ("3124567" if case["writes"] else "1234567")
    if version == "after":
        assert correct == len(cases)
    print(f"{version}: {writes} PATCH, {len(cases)} list reads + 1 Manual recheck, {correct} intended orders")
