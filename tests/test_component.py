"""The component must compile to the JSX the bridge understands."""

import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
import reflex as rx
import reflex_google_analytics_reactjs as rga

PACKAGE_DIR = Path(__file__).parents[1] / "custom_components" / "reflex_google_analytics_reactjs"


class DemoState(rx.State):
    consent: dict[str, str] = {}

    @rx.event
    def on_page_view(self, payload: dict):
        pass


def test_library_points_to_the_shared_jsx_bridge():
    assert rga.GoogleAnalytics.library.startswith("$/public/external/reflex_google_analytics_reactjs/")
    assert rga.GoogleAnalytics.library.endswith("google_analytics.jsx")
    assert rga.GoogleAnalytics.tag == "ReflexGoogleAnalytics"


def test_react_ga4_is_pinned():
    assert rga.REACT_GA4_VERSION == "3.0.1"
    component = rga.google_analytics(config=False)
    assert component.lib_dependencies == ["react-ga4@3.0.1"]


def test_props_compile_to_camel_case():
    rendered = str(
        rga.google_analytics(
            config=False,
            measurement_id="G-ABC123",
            test_mode=True,
            track_page_views=False,
            exclude_paths=["/admin/*"],
            default_consent=rga.DENY_ALL_CONSENT,
        )
    )
    for expected in (
        'measurementId:"G-ABC123"',
        "testMode:true",
        "trackPageViews:false",
        "excludePaths:",
        "defaultConsent:",
    ):
        assert expected in rendered
    # gtag parameter names inside dicts must stay snake_case.
    assert '"analytics_storage"' in rendered


def test_config_object_and_explicit_props_merge():
    config = rga.GoogleAnalyticsConfig(measurement_id="G-FROMCFG", debug_mode=True)
    rendered = str(rga.google_analytics(config=config, debug_mode=False))
    assert 'measurementId:"G-FROMCFG"' in rendered
    assert "debugMode:false" in rendered  # explicit prop wins


def test_config_path(tmp_path):
    path = tmp_path / "ga.toml"
    path.write_text('measurement_id = "G-PATH1"\n', encoding="utf-8")
    assert 'measurementId:"G-PATH1"' in str(rga.google_analytics(config=str(path)))


def test_event_triggers_and_state_bound_consent():
    component = rga.google_analytics(
        config=False, consent=DemoState.consent, on_page_view=DemoState.on_page_view
    )
    assert "on_page_view" in component.event_triggers
    assert {"on_ready", "on_page_view", "on_command"} <= set(component.get_event_triggers())
    assert "consent" in str(component)


def test_install_adds_an_app_wrap():
    app = rx.App()
    rga.install(
        app, config=rga.GoogleAnalyticsConfig(measurement_id="G-APP1"), on_page_view=DemoState.on_page_view
    )
    wrap = app.extra_app_wraps[(1, "GoogleAnalytics")]
    component = wrap(True)
    assert isinstance(component, rga.GoogleAnalytics)
    assert 'measurementId:"G-APP1"' in str(component)


def test_install_custom_order_and_disabled_config():
    # install() only touches extra_app_wraps; a stub avoids a second rx.App per process.
    app = SimpleNamespace(extra_app_wraps={})
    rga.install(app, config=False, order=7, measurement_id="G-X1", enabled=False)
    assert "enabled:false" in str(app.extra_app_wraps[(7, "GoogleAnalytics")](True))


def test_pyi_stub_docstrings_are_clean():
    stub = (PACKAGE_DIR / "google_analytics.pyi").read_text(encoding="utf-8")
    body = stub.split("class GoogleAnalytics", 1)[1]
    assert "----------" not in body
    assert "include_hash: no description" not in body
    assert "include_hash: Include the URL hash fragment" in body


def test_jsx_bridge_hardening_guards():
    jsx = (PACKAGE_DIR / "google_analytics.jsx").read_text(encoding="utf-8")
    assert "isSafeGtagUrl" in jsx
    assert "isSafeNonce" in jsx
    assert "normalizeTrackers" in jsx
    assert "MAX_PENDING_COMMANDS" in jsx
    assert '"[circular]"' in jsx
    assert 'typeof value === "bigint"' in jsx


@pytest.mark.parametrize(
    "kwargs, message",
    [
        ({"measurement_id": "UA-123-1"}, "not a Google tag id"),
        ({"gtag_url": "javascript:alert(1)"}, "https://"),
        ({"gtag_url": "//evil.example/gtag.js"}, "protocol-relative"),
        ({"nonce": 'bad"><script>'}, "nonce"),
        ({"exclude_paths": ["admin"]}, "must start with '/'"),
        ({"trackers": [{"trackingId": "UA-999-1"}]}, "not a Google tag id"),
    ],
)
def test_direct_props_are_validated(kwargs, message):
    with pytest.raises(rga.ConfigError, match=message):
        rga.google_analytics(config=False, **kwargs)


def test_direct_valid_and_dynamic_var_props_compile():
    rendered = str(
        rga.google_analytics(
            config=False,
            measurement_id="G-DIRECT1",
            gtag_url="/metrics/gtag.js",
            nonce="validNonce_123==",
            consent=DemoState.consent,
        )
    )
    assert 'measurementId:"G-DIRECT1"' in rendered
    assert 'gtagUrl:"/metrics/gtag.js"' in rendered
    assert 'nonce:"validNonce_123=="' in rendered


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_jsx_bridge_syntax_valid():
    jsx = (PACKAGE_DIR / "google_analytics.jsx").read_text(encoding="utf-8")
    result = subprocess.run(
        ["node", "--input-type=module", "--check"],
        input=jsx,
        text=True,
        capture_output=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_jsx_bridge_unit_tests():
    test_file = Path(__file__).parent / "test_bridge.mjs"
    result = subprocess.run(
        ["node", "--test", str(test_file)],
        text=True,
        capture_output=True,
        check=False,
    )
    assert result.returncode == 0, f"{result.stdout}\n{result.stderr}"
