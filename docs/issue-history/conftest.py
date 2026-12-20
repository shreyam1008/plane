# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from importlib.util import module_from_spec, spec_from_file_location

import pytest

from plane.tests.conftest import api_client, create_user, plane_server, session_client, user_data, workspace  # noqa: F401
from plane.tests.contract.app.test_authentication import setup_instance  # noqa: F401


@pytest.fixture(scope="session")
def preview_get():
    # Keep the original package name for the view's relative imports.
    spec = spec_from_file_location("plane.app.views.issue.preview_activity", "/preview_activity.py")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.IssueActivityEndpoint.get
