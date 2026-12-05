#!/usr/bin/env python3
"""
Caprice Studio — Comprehensive Interactive UX QA & Visual Audit Sweep
Exercises every mode, button, toggle, checkbox, drawer, popover, and popup
against the live app at http://127.0.0.1:4173/, asserts zero console/page
errors, zero horizontal clipping, dynamic iPad rotation reflow, and a strict
>= 32px rendered staff-height floor across all Classics excerpts.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

BASE_URL = os.environ.get("CAPRICE_URL", "http://127.0.0.1:4173/")
REPO_ROOT = Path("/home/antigravity/generative-etudes")
OUT_DIR = REPO_ROOT / "qa-screenshots" / "ux-sweep"
ARTIFACT_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "74fe7038-e96a-431d-b01e-61cc67edcf6f/screenshots/ux-sweep"
)


def measure_score_svg(page: Page) -> dict[str, Any]:
    """Return rendered SVG bounding box, viewBox, and effective staff height (px)."""
    return page.evaluate(
        """() => {
            const container = document.querySelector('[data-testid="vexflow-score-container"]');
            if (!container) return { found: false };
            const svg = container.querySelector('svg');
            if (!svg) return { found: false };
            const rect = svg.getBoundingClientRect();
            const vbAttr = svg.getAttribute('viewBox') || '';
            const parts = vbAttr.trim().split(/[\\s,]+/).map(Number);
            const vbW = parts.length === 4 ? parts[2] : rect.width;
            const vbH = parts.length === 4 ? parts[3] : rect.height;
            const scaleX = vbW > 0 ? rect.width / vbW : 1;
            const scaleY = vbH > 0 ? rect.height / vbH : 1;
            const effectiveScale = Math.min(scaleX, scaleY);
            // VexFlow standard 5-line stave height is 40 virtual units (4 spaces * 10px)
            const staffHeightPx = effectiveScale * 40;
            return {
                found: true,
                rectW: Math.round(rect.width * 10) / 10,
                rectH: Math.round(rect.height * 10) / 10,
                vbW: Math.round(vbW * 10) / 10,
                vbH: Math.round(vbH * 10) / 10,
                effectiveScale: Math.round(effectiveScale * 1000) / 1000,
                staffHeightPx: Math.round(staffHeightPx * 10) / 10,
            };
        }"""
    )


def check_no_horizontal_overflow(page: Page, label: str, issues: list[str]) -> None:
    metrics = page.evaluate(
        """() => ({
            scrollW: document.documentElement.scrollWidth,
            clientW: document.documentElement.clientWidth,
            bodyScrollW: document.body.scrollWidth,
            bodyClientW: document.body.clientWidth,
        })"""
    )
    if metrics["scrollW"] > metrics["clientW"] + 2 or metrics["bodyScrollW"] > metrics["bodyClientW"] + 2:
        issues.append(f"[{label}] Horizontal overflow detected: {metrics}")


def wait_for_score_svg(page: Page, timeout: int = 8000) -> None:
    page.locator('[data-testid="vexflow-score-container"] svg').first.wait_for(
        state="visible", timeout=timeout
    )
    page.wait_for_timeout(250)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

    console_errors: list[str] = []
    page_errors: list[str] = []
    issues: list[str] = []
    checks: dict[str, Any] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1024, "height": 1366},
            device_scale_factor=2,
        )
        page = context.new_page()

        page.on(
            "console",
            lambda msg: console_errors.append(f"{msg.type}: {msg.text}")
            if msg.type == "error"
            else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        # Fresh load (clear localStorage so cold launch defaults are verified)
        page.goto(BASE_URL, wait_until="networkidle")
        page.evaluate("() => { localStorage.clear(); sessionStorage.clear(); }")
        page.reload(wait_until="networkidle")
        wait_for_score_svg(page)

        # ------------------------------------------------------------------
        # COLD LAUNCH CHECKS: Classics default + Wordmark + Clean Dock
        # ------------------------------------------------------------------
        top_text = page.locator("header").inner_text()
        checks["cold_launch_topbar"] = top_text
        if "Caprice" not in top_text:
            issues.append("TopBar missing minimalist 'Caprice' wordmark")
        if "Studio" not in top_text or "Classics" not in top_text:
            issues.append("TopBar missing 'Studio | Classics' toggle")

        # Verify no boxed SVG icon badge inside the Caprice brand button
        brand_svgs = page.locator('header [aria-label="Caprice Studio"] svg').count()
        checks["brand_svg_count"] = brand_svgs
        if brand_svgs > 0:
            issues.append(f"TopBar brand still has {brand_svgs} SVG icon(s); expected pure serif wordmark")

        # Verify bottom dock has no rating pills
        dock_text = page.locator("footer, [role='contentinfo'], nav").last.inner_text()
        body_text = page.locator("body").inner_text()
        for forbidden in ["Verbatim Public Domain", "Verbatim PD", "Too Easy", "Just Right", "Too Hard", "Rate Only"]:
            if forbidden in body_text:
                issues.append(f"Forbidden text found on Classics cold launch: {forbidden!r}")

        # Verify whisper-quiet Classics no-key caption
        if "Random shuffle" not in body_text or "Connect AI" not in body_text:
            issues.append("Missing whisper-quiet Classics 'Random shuffle · Connect AI' caption on cold launch")

        # ------------------------------------------------------------------
        # 02_classics_stand.png (1024x1366) — cold launch is Classics!
        # ------------------------------------------------------------------
        check_no_horizontal_overflow(page, "02_classics_stand", issues)
        page.screenshot(path=str(OUT_DIR / "02_classics_stand.png"))
        checks["02_classics_svg"] = measure_score_svg(page)

        # Verify composer name is visible on Classics stand
        composers = ["J.S. Bach", "Niccolò Paganini", "Hans Sitt"]
        if not any(c in body_text for c in composers):
            issues.append("Classics stand view missing clean composer name (J.S. Bach / Niccolò Paganini / Hans Sitt)")

        # ------------------------------------------------------------------
        # 01_studio_stand.png (1024x1366) — Click Studio in TopBar
        # ------------------------------------------------------------------
        page.locator('header [aria-label="Repertoire Source"]').get_by_role("button", name="Studio").click()
        page.wait_for_timeout(350)
        studio_text = page.locator("body").inner_text()
        if "Studio composes bespoke violin etudes on demand with Gemini" not in studio_text:
            issues.append("Studio gate card missing expected copy when no Gemini API key is in RAM")
        if "Connect Gemini Key" not in studio_text or "Switch to Classics" not in studio_text:
            issues.append("Studio gate card missing 'Connect Gemini Key' or 'Switch to Classics' buttons")
        if page.locator('[data-testid="vexflow-score-container"] svg').count() > 0:
            issues.append("Studio mode rendered a score SVG without a Gemini API key (should show gate card only)")
        check_no_horizontal_overflow(page, "01_studio_stand", issues)
        page.screenshot(path=str(OUT_DIR / "01_studio_stand.png"))
        checks["01_studio_gate_verified"] = True

        # Click "Switch to Classics" inside the Studio gate card to verify it works
        page.get_by_role("button", name="Switch to Classics").click()
        wait_for_score_svg(page)

        # ------------------------------------------------------------------
        # 03_workout_mix_studio.png — Open Practice Focus drawer -> Studio
        # ------------------------------------------------------------------
        page.locator('button[aria-label="Practice Focus & Skill Radar"]').click()
        drawer = page.locator('[aria-label="Practice Focus and Skill Radar"]')
        drawer.wait_for(state="visible", timeout=5000)
        drawer.locator('[aria-label="Repertoire Mode"]').get_by_role("button", name="Studio").click()
        page.wait_for_timeout(300)
        drawer_studio_text = drawer.inner_text().lower()
        for expected in ["comfort level", "physical state", "kreutzer", "polo", "shifting & arpeggios", "agility & trills"]:
            if expected not in drawer_studio_text:
                issues.append(f"WorkoutMixDrawer Studio mode missing {expected!r}")
        page.screenshot(path=str(OUT_DIR / "03_workout_mix_studio.png"))

        # ------------------------------------------------------------------
        # 04_workout_mix_classics.png — Switch to Classics inside drawer
        # ------------------------------------------------------------------
        drawer.locator('[aria-label="Repertoire Mode"]').get_by_role("button", name="Classics").click()
        page.wait_for_timeout(300)
        authors_group = drawer.locator('[aria-label="Classic authors to mix"]')
        authors_group.wait_for(state="visible", timeout=5000)
        authors_text = authors_group.inner_text()
        for c in composers:
            if c not in authors_text:
                issues.append(f"WorkoutMixDrawer Classics missing author checkbox for {c!r}")
        page.screenshot(path=str(OUT_DIR / "04_workout_mix_classics.png"))

        # Uncheck J.S. Bach and Hans Sitt, leaving ONLY Niccolò Paganini checked
        authors_group.get_by_text("J.S. Bach").click()
        page.wait_for_timeout(150)
        authors_group.get_by_text("Hans Sitt").click()
        page.wait_for_timeout(200)

        # Close drawer, click Next Etude twice, assert ONLY Niccolò Paganini is served
        drawer.locator('button[aria-label="Close practice focus drawer"]').click()
        drawer.wait_for(state="hidden", timeout=5000)
        page.wait_for_timeout(250)

        paganini_only_results = []
        for step in range(2):
            page.locator('button[aria-label="Next Etude"]').click()
            wait_for_score_svg(page)
            stage_text = page.locator("main").inner_text()
            has_paganini = "Niccolò Paganini" in stage_text
            has_other = ("J.S. Bach" in stage_text) or ("Hans Sitt" in stage_text)
            paganini_only_results.append({"step": step + 1, "has_paganini": has_paganini, "has_other": has_other})
            if not has_paganini or has_other:
                issues.append(f"Author filter failed on Next Etude #{step + 1}: expected only Niccolò Paganini")
        checks["author_filter_test"] = paganini_only_results

        # Re-open drawer and re-check J.S. Bach and Hans Sitt
        page.locator('button[aria-label="Practice Focus & Skill Radar"]').click()
        drawer.wait_for(state="visible", timeout=5000)
        authors_group = drawer.locator('[aria-label="Classic authors to mix"]')
        authors_group.get_by_text("J.S. Bach").click()
        page.wait_for_timeout(120)
        authors_group.get_by_text("Hans Sitt").click()
        page.wait_for_timeout(150)
        drawer.locator('button[aria-label="Close practice focus drawer"]').click()
        drawer.wait_for(state="hidden", timeout=5000)

        # ------------------------------------------------------------------
        # 05_coach_notes_tab.png — Journal & AI -> Coach Notes tab
        # ------------------------------------------------------------------
        page.locator('button[aria-label="Journal & AI"]').click()
        ai_drawer = page.locator('[aria-label="Journal and Gemini AI"]')
        ai_drawer.wait_for(state="visible", timeout=5000)
        ai_drawer.get_by_role("button", name="Coach Notes").click()
        page.wait_for_timeout(300)

        # Edit Today's Session Focus note
        today_ta = ai_drawer.locator('textarea[aria-label="Today\'s Session Focus Markdown"]')
        today_ta.wait_for(state="visible", timeout=5000)
        today_ta.fill("Relax left thumb in 3rd position; crisp martele on E string.")
        page.wait_for_timeout(200)

        # Expand exact Markdown context preview to visibly verify zero meta-boilerplate
        md_toggle = ai_drawer.get_by_text("View exact Markdown context sent to Gemini")
        if md_toggle.count() > 0:
            md_toggle.click()
            page.wait_for_timeout(200)

        # Check Markdown preview has ZERO "PRACTICE NOTES (human-edited" boilerplate
        ai_drawer_text = ai_drawer.inner_text()
        if "PRACTICE NOTES (human-edited" in ai_drawer_text:
            issues.append("Coach Notes Markdown preview still contains 'PRACTICE NOTES (human-edited' boilerplate!")
        if "## Today's Session Focus" not in ai_drawer_text:
            issues.append("Coach Notes expanded Markdown preview missing '## Today's Session Focus'")
        for expected in ["Recent Sessions (Last 3)", "Long-Term Playing Style", "New Session / Clear Today"]:
            if expected not in ai_drawer_text:
                issues.append(f"Coach Notes tab missing {expected!r}")

        page.screenshot(path=str(OUT_DIR / "05_coach_notes_tab.png"))

        # Test "New Session / Clear Today" folds today's note into Recent Sessions
        ai_drawer.get_by_role("button", name="New Session / Clear Today").click()
        page.wait_for_timeout(300)
        recent_ta = ai_drawer.locator('textarea[aria-label="Recent Sessions (Last 3)"]')
        recent_val = recent_ta.input_value()
        today_val_after = today_ta.input_value()
        checks["coach_notes_fold"] = {"today_after": today_val_after, "recent_after": recent_val}
        if "Relax left thumb" not in recent_val:
            issues.append(f"'New Session / Clear Today' did not fold note into Recent Sessions: {recent_val!r}")

        # ------------------------------------------------------------------
        # 06_ai_compose_tab.png — AI Compose tab
        # ------------------------------------------------------------------
        ai_drawer.get_by_role("button", name="AI Compose").click()
        page.wait_for_timeout(300)
        page.screenshot(path=str(OUT_DIR / "06_ai_compose_tab.png"))

        # ------------------------------------------------------------------
        # 07_gemini_auth_tab.png — Gemini Auth tab
        # ------------------------------------------------------------------
        ai_drawer.get_by_role("button", name="Gemini Auth").click()
        page.wait_for_timeout(300)
        auth_text = ai_drawer.inner_text()
        auth_lower = auth_text.lower()
        for forbidden in ["OpenAI", "Anthropic", "OpenRouter", "Generation Mode", "Auto-compose on Next"]:
            if forbidden in auth_text:
                issues.append(f"Gemini Auth tab contains forbidden text: {forbidden!r}")
        for expected in ["ram", "fetch models", "voice capture"]:
            if expected not in auth_lower:
                issues.append(f"Gemini Auth tab missing expected text: {expected!r}")
        has_autocomplete_form = ai_drawer.locator('form[autocomplete="on"]').count() > 0
        checks["gemini_auth_autocomplete_form"] = has_autocomplete_form
        if not has_autocomplete_form:
            issues.append("Gemini Auth tab missing <form autocomplete='on'> for Face ID / Password Manager")

        page.screenshot(path=str(OUT_DIR / "07_gemini_auth_tab.png"))
        ai_drawer.locator('button[aria-label="Close Journal and AI drawer"]').click()
        ai_drawer.wait_for(state="hidden", timeout=5000)

        # ------------------------------------------------------------------
        # 08_history_drawer.png — Bookmark + History Drawer (Recent & Saved)
        # ------------------------------------------------------------------
        bm_btn = page.locator('header button[aria-label="Bookmark this etude"]')
        if bm_btn.count() > 0:
            bm_btn.click()
            page.wait_for_timeout(200)
        page.locator('header button[aria-label="History & Saved Etudes"]').click()
        hist_drawer = page.locator('[aria-label="Session and Saved Etudes"]')
        hist_drawer.wait_for(state="visible", timeout=5000)
        hist_text = hist_drawer.inner_text()
        if "Recent" not in hist_text or "Saved ★" not in hist_text:
            issues.append("History drawer missing Recent or Saved ★ tabs")
        # Click Saved ★ tab and verify bookmark appears
        hist_drawer.get_by_role("button", name="Saved ★").click()
        page.wait_for_timeout(250)
        saved_text = hist_drawer.inner_text()
        if "Saved 0" in saved_text or "No saved etudes" in saved_text:
            issues.append("History Saved ★ tab is empty after bookmarking current etude")
        page.screenshot(path=str(OUT_DIR / "08_history_drawer.png"))
        hist_drawer.locator('button[aria-label="Close history drawer"]').click()
        hist_drawer.wait_for(state="hidden", timeout=5000)

        # ------------------------------------------------------------------
        # 09_display_popover.png — Stand Display Popover
        # ------------------------------------------------------------------
        page.locator('header button[aria-label="Stand Display Settings"]').click()
        disp_pop = page.locator('[aria-label="Stand Display and Ergonomics Settings"]')
        disp_pop.wait_for(state="visible", timeout=5000)
        disp_text = disp_pop.inner_text()
        for expected in ["Sheet", "Stage Dark", "Print Crisp", "Fingerings", "Bowings", "Position Hints", "Mirror Dock", "Full-Screen Stand Mode"]:
            if expected not in disp_text:
                issues.append(f"Stand Display popover missing {expected!r}")
        for forbidden in ["Musical Cue", "Rate Only"]:
            if forbidden in disp_text:
                issues.append(f"Stand Display popover still has dead toggle {forbidden!r}")
        page.screenshot(path=str(OUT_DIR / "09_display_popover.png"))

        # ------------------------------------------------------------------
        # 10_stage_dark_classics.png — Switch to Stage Dark theme
        # ------------------------------------------------------------------
        disp_pop.get_by_role("button", name="Stage Dark").click()
        page.wait_for_timeout(300)
        # Close popover by pressing Escape
        page.keyboard.press("Escape")
        page.wait_for_timeout(250)
        bg_color = page.evaluate("() => getComputedStyle(document.body).backgroundColor")
        checks["stage_dark_bg"] = bg_color
        page.screenshot(path=str(OUT_DIR / "10_stage_dark_classics.png"))

        # Switch back to Sheet theme
        page.locator('header button[aria-label="Stand Display Settings"]').click()
        disp_pop.wait_for(state="visible", timeout=5000)
        disp_pop.get_by_role("button", name="Sheet").click()
        page.wait_for_timeout(200)
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)

        # ------------------------------------------------------------------
        # 11_typed_steer_popover.png — Click Steer button in bottom dock
        # ------------------------------------------------------------------
        page.locator('button[aria-label="Type a session steer"]').click()
        steer_pop = page.locator('[aria-label="Typed Session Steer"]')
        steer_pop.wait_for(state="visible", timeout=5000)
        page.screenshot(path=str(OUT_DIR / "11_typed_steer_popover.png"))
        steer_pop.locator('button[aria-label="Close typed steer"]').click()
        steer_pop.wait_for(state="hidden", timeout=5000)

        # ------------------------------------------------------------------
        # 12_connect_ai_modal.png — Click Speak with no API key
        # ------------------------------------------------------------------
        page.locator('button[aria-label="Tap to speak between etudes"]').click()
        connect_modal = page.locator('[aria-label="Connect Google Gemini for Voice and Semantic Steering"]')
        connect_modal.wait_for(state="visible", timeout=5000)
        if connect_modal.locator('form[autocomplete="on"]').count() == 0:
            issues.append("Connect AI modal missing <form autocomplete='on'> for Face ID autofill")
        page.screenshot(path=str(OUT_DIR / "12_connect_ai_modal.png"))
        connect_modal.locator('button[aria-label="Close Connect AI dialog"]').click()
        connect_modal.wait_for(state="hidden", timeout=5000)

        # ------------------------------------------------------------------
        # 13_stand_mode_landscape.png (1366x1024) — Press 'f' for Stand Mode
        # ------------------------------------------------------------------
        page.set_viewport_size({"width": 1366, "height": 1024})
        page.wait_for_timeout(500)
        page.keyboard.press("f")
        page.wait_for_timeout(450)
        exit_btn = page.locator('button[aria-label="Exit Full-Screen Stand Mode"]')
        exit_btn.wait_for(state="visible", timeout=5000)
        stand_body = page.locator("body").inner_text()
        for forbidden in ["Too Easy", "Just Right", "Too Hard"]:
            if forbidden in stand_body:
                issues.append(f"Full-Screen Stand Mode still shows rating text: {forbidden!r}")
        check_no_horizontal_overflow(page, "13_stand_mode_landscape", issues)
        page.screenshot(path=str(OUT_DIR / "13_stand_mode_landscape.png"))
        page.keyboard.press("Escape")
        exit_btn.wait_for(state="hidden", timeout=5000)
        page.wait_for_timeout(350)

        # ------------------------------------------------------------------
        # 15_rotation_landscape_to_portrait.png — Dynamic rotation WITHOUT reload!
        # ------------------------------------------------------------------
        landscape_svg = measure_score_svg(page)
        page.set_viewport_size({"width": 1024, "height": 1366})
        page.evaluate("() => { window.dispatchEvent(new Event('orientationchange')); window.dispatchEvent(new Event('resize')); }")
        page.wait_for_timeout(600)
        portrait_svg = measure_score_svg(page)
        checks["dynamic_rotation"] = {
            "landscape_1366x1024": landscape_svg,
            "portrait_1024x1366_no_reload": portrait_svg,
        }
        # In landscape, vbW > vbH; in portrait, vbH should increase or vbW should decrease significantly
        if landscape_svg.get("found") and portrait_svg.get("found"):
            l_ratio = landscape_svg["vbW"] / max(1, landscape_svg["vbH"])
            p_ratio = portrait_svg["vbW"] / max(1, portrait_svg["vbH"])
            checks["dynamic_rotation"]["aspect_ratio_change"] = {
                "landscape_vb_ratio": round(l_ratio, 3),
                "portrait_vb_ratio": round(p_ratio, 3),
            }
            if p_ratio >= l_ratio * 0.95:
                issues.append(
                    f"Dynamic Landscape->Portrait rotation did not reflow score aspect ratio! "
                    f"landscape={landscape_svg}, portrait={portrait_svg}"
                )
        page.screenshot(path=str(OUT_DIR / "15_rotation_landscape_to_portrait.png"))

        # ------------------------------------------------------------------
        # 16_paganini_caprice2_staff_floor.png & ALL 14 CLASSICS STAFF FLOOR SWEEP
        # ------------------------------------------------------------------
        staff_audit: list[dict[str, Any]] = []
        for mode_label, vp in [("portrait_1024x1366", {"width": 1024, "height": 1366}), ("landscape_1366x1024", {"width": 1366, "height": 1024})]:
            page.set_viewport_size(vp)
            page.wait_for_timeout(500)
            # Open Practice Focus drawer in Classics mode to get the full list of excerpts
            page.locator('button[aria-label="Practice Focus & Skill Radar"]').click()
            drawer.wait_for(state="visible", timeout=5000)
            drawer.locator('[aria-label="Repertoire Mode"]').get_by_role("button", name="Classics").click()
            page.wait_for_timeout(250)

            # Find all excerpt buttons inside the Classics list
            # Excerpt buttons have title text containing composer or piece title inside the scrollable list
            excerpt_buttons = drawer.locator("button").filter(has_text="bars")
            count = excerpt_buttons.count()
            if count == 0:
                # Fallback: locate by known composers inside the list (excluding the 3 author chips)
                excerpt_buttons = drawer.locator("div.space-y-1\\.5 button, div.space-y-2 button")
                count = excerpt_buttons.count()
            checks[f"classics_excerpt_count_{mode_label}"] = count

            # Collect all excerpt titles first
            titles: list[str] = []
            for idx in range(count):
                lines = [ln.strip() for ln in excerpt_buttons.nth(idx).inner_text().splitlines() if ln.strip()]
                label = " — ".join(lines[:3]) if lines else f"excerpt-{idx}"
                titles.append(label)

            # Close drawer first
            drawer.locator('button[aria-label="Close practice focus drawer"]').click()
            drawer.wait_for(state="hidden", timeout=5000)

            for idx, title in enumerate(titles):
                page.locator('button[aria-label="Practice Focus & Skill Radar"]').click()
                drawer.wait_for(state="visible", timeout=5000)
                drawer.locator('[aria-label="Repertoire Mode"]').get_by_role("button", name="Classics").click()
                page.wait_for_timeout(150)
                btns = drawer.locator("button").filter(has_text="bars")
                if btns.count() == 0:
                    btns = drawer.locator("div.space-y-1\\.5 button, div.space-y-2 button")
                btns.nth(idx).click()
                drawer.wait_for(state="hidden", timeout=5000)
                wait_for_score_svg(page)
                metrics = measure_score_svg(page)
                entry = {"viewport": mode_label, "title": title, **metrics}
                staff_audit.append(entry)
                if not metrics.get("found") or metrics.get("staffHeightPx", 0) < 32.0:
                    issues.append(
                        f"Staff height below 32px floor on {mode_label} for {title!r}: {metrics}"
                    )
                # Screenshot Paganini Caprice #2 Opening (Bars 1–12) in Portrait
                if mode_label == "portrait_1024x1366" and "No. 2 in B Minor" in title and "1–12" in title:
                    page.screenshot(path=str(OUT_DIR / "16_paganini_caprice2_staff_floor.png"))

        checks["staff_audit_summary"] = {
            "total_measured": len(staff_audit),
            "min_staff_height_px": min((x.get("staffHeightPx", 0) for x in staff_audit), default=0),
            "max_staff_height_px": max((x.get("staffHeightPx", 0) for x in staff_audit), default=0),
            "all_above_32px": all(x.get("staffHeightPx", 0) >= 32.0 for x in staff_audit),
            "entries": staff_audit,
        }

        # ------------------------------------------------------------------
        # 14_compact_mobile.png (390x844) — Compact Mobile Layout
        # ------------------------------------------------------------------
        page.set_viewport_size({"width": 390, "height": 844})
        page.evaluate("() => { window.dispatchEvent(new Event('resize')); }")
        page.wait_for_timeout(600)
        check_no_horizontal_overflow(page, "14_compact_mobile", issues)
        page.screenshot(path=str(OUT_DIR / "14_compact_mobile.png"))

        browser.close()

    # Copy all screenshots to artifact directory
    copied = []
    for png in sorted(OUT_DIR.glob("*.png")):
        shutil.copy2(png, ARTIFACT_DIR / png.name)
        copied.append(png.name)

    report = {
        "base_url": BASE_URL,
        "screenshots": copied,
        "console_errors": console_errors,
        "page_errors": page_errors,
        "issues": issues,
        "checks": checks,
    }
    (OUT_DIR / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"Screenshots captured: {len(copied)} -> {copied}")
    print(f"Console errors: {len(console_errors)}")
    print(f"Page errors: {len(page_errors)}")
    print(f"Issues found: {len(issues)}")
    for iss in issues:
        print(f"  [ISSUE] {iss}")
    if checks.get("staff_audit_summary"):
        s = checks["staff_audit_summary"]
        print(
            f"Staff floor sweep: {s['total_measured']} renders, "
            f"min={s['min_staff_height_px']}px, max={s['max_staff_height_px']}px, "
            f"all>=32px={s['all_above_32px']}"
        )
    return 0 if (not console_errors and not page_errors and not issues) else 1


if __name__ == "__main__":
    sys.exit(main())
