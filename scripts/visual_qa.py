#!/usr/bin/env python3
"""
Caprice Studio — Comprehensive Playwright E2E, Multi-Viewport Geometry & Visual Screenshot Verifier.

Serves /home/antigravity/generative-etudes/dist on http://127.0.0.1:4199, exercises all required
user flows and viewports, asserts layout/engraving/interactive invariants, captures 11 crisp PNGs
into qa-screenshots/ (and copies them to the swarm brain screenshots/ dir), and emits qa-report.json.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import shutil
import socketserver
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List

from playwright.sync_api import Page, sync_playwright

PROJECT_ROOT = Path("/home/antigravity/generative-etudes")
DIST_DIR = PROJECT_ROOT / "dist"
SCREENSHOT_DIR = PROJECT_ROOT / "qa-screenshots"
BRAIN_SCREENSHOT_DIR = Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/74fe7038-e96a-431d-b01e-61cc67edcf6f/screenshots"
)
PORT = 4199
BASE_URL = f"http://127.0.0.1:{PORT}/"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass


class ReusableTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_static_server(directory: Path, port: int) -> ReusableTCPServer:
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = ReusableTCPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def wait_for_score_svg(page: Page, wait_ms: int = 280) -> None:
    page.wait_for_selector('[data-testid="vexflow-score-container"] svg', state="visible", timeout=10000)
    page.wait_for_timeout(wait_ms)


def collect_score_metrics(page: Page) -> Dict[str, Any]:
    return page.evaluate(
        """() => {
            const docEl = document.documentElement;
            const innerW = window.innerWidth;
            const innerH = window.innerHeight;
            const scrollW = docEl.scrollWidth;
            const scrollH = docEl.scrollHeight;

            const main = document.querySelector('main');
            const mainRect = main ? main.getBoundingClientRect() : null;
            const header = document.querySelector('header');
            const headerRect = header ? header.getBoundingClientRect() : null;
            const footer = document.querySelector('footer');
            const footerRect = footer ? footer.getBoundingClientRect() : null;

            const svg = document.querySelector('[data-testid="vexflow-score-container"] svg');
            const svgRect = svg ? svg.getBoundingClientRect() : null;
            const paperCard = main ? main.firstElementChild : null;
            const paperRect = paperCard ? paperCard.getBoundingClientRect() : null;

            const titleEl = main ? main.querySelector('h1') : null;
            const etudeTitle = titleEl ? titleEl.textContent.trim() : '';

            const paths = svg ? svg.querySelectorAll('path').length : 0;
            const texts = svg ? svg.querySelectorAll('text').length : 0;
            const staveGroups = svg ? svg.querySelectorAll('.vf-stave').length : 0;
            const staveYs = svg
                ? Array.from(svg.querySelectorAll('.vf-stave'))
                      .map((g) => Math.round(g.getBoundingClientRect().top))
                      .filter((v, i, arr) => arr.findIndex((x) => Math.abs(x - v) <= 6) === i)
                : [];

            const svgInks = new Set();
            if (svg) {
                svg.querySelectorAll('path, text, rect, line, ellipse, polygon').forEach((el) => {
                    const fill = el.getAttribute('fill');
                    const stroke = el.getAttribute('stroke');
                    if (fill && fill !== 'none') svgInks.add(fill.toUpperCase());
                    if (stroke && stroke !== 'none') svgInks.add(stroke.toUpperCase());
                });
            }

            const isVis = (el) => {
                if (!el) return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            };
            const nextBtn = Array.from(document.querySelectorAll('button[aria-label="Next Etude"]')).find(isVis);
            const nextRect = nextBtn ? nextBtn.getBoundingClientRect() : null;
            const speakBtn = Array.from(document.querySelectorAll(
                'button[aria-label="Tap to speak between etudes"], button[aria-label="Stop speaking and apply steer"], button[aria-label="Speak steer"]'
            )).find(isVis);
            const speakRect = speakBtn ? speakBtn.getBoundingClientRect() : null;

            const ratingBtns = Array.from(
                document.querySelectorAll('div[aria-label="Rate how that etude felt"] button, button[aria-label^="Rate "]')
            ).filter(isVis);
            const prevBtn = Array.from(document.querySelectorAll('button[aria-label="Previous Etude"]')).find(isVis);
            const steerBtn = Array.from(document.querySelectorAll('button[aria-label="Type a session steer"]')).find(isVis);

            const topPill = document.querySelector('header button[title="Open Practice Focus & Comfort"]');
            const topPillText = topPill ? topPill.textContent.replace(/\\s+/g, ' ').trim() : '';

            const steerChipClose = document.querySelector(
                'header button[aria-label="Clear active steer and return to Auto Musical Mix"]'
            );
            const steerChipText = steerChipClose && steerChipClose.parentElement
                ? steerChipClose.parentElement.textContent.replace(/\\s+/g, ' ').trim()
                : '';

            const dockBtns = footer ? Array.from(footer.querySelectorAll('button')) : [];
            const visibleDockBtns = dockBtns.filter((b) => {
                const st = window.getComputedStyle(b);
                const r = b.getBoundingClientRect();
                return st.display !== 'none' && r.width > 0 && r.height > 0;
            });
            const allDockButtonsInViewport = visibleDockBtns.every((b) => {
                const r = b.getBoundingClientRect();
                return r.left >= 0 && r.right <= innerW + 0.5 && r.bottom <= innerH + 0.5;
            });
            const dockYs = visibleDockBtns.map((b) => Math.round(b.getBoundingClientRect().top));
            const dockSingleRow = dockYs.length >= 4 && (Math.max(...dockYs) - Math.min(...dockYs) <= 6);

            return {
                viewport: { innerW, innerH },
                scroll: { scrollW, scrollH },
                noVerticalOverflow: scrollH <= innerH,
                noHorizontalOverflow: scrollW <= innerW,
                allDockButtonsInViewport,
                dockSingleRow,
                visibleDockButtonCount: visibleDockBtns.length,
                ratingButtonCount: ratingBtns.length,
                prevVisible: Boolean(prevBtn),
                steerVisible: Boolean(steerBtn),
                headerHeight: headerRect ? Math.round(headerRect.height * 10) / 10 : 0,
                footerHeight: footerRect ? Math.round(footerRect.height * 10) / 10 : 0,
                mainHeight: mainRect ? Math.round(mainRect.height * 10) / 10 : 0,
                mainHeightRatio: mainRect ? Math.round((mainRect.height / innerH) * 1000) / 1000 : 0,
                paperHeight: paperRect ? Math.round(paperRect.height * 10) / 10 : 0,
                paperHeightRatio: paperRect ? Math.round((paperRect.height / innerH) * 1000) / 1000 : 0,
                svgPresent: Boolean(svg),
                svgSize: svgRect
                    ? { w: Math.round(svgRect.width), h: Math.round(svgRect.height) }
                    : null,
                svgPathCount: paths,
                svgTextCount: texts,
                staveGroupCount: staveGroups,
                systemCount: staveYs.length,
                svgInks: Array.from(svgInks).slice(0, 12),
                etudeTitle,
                topPillText,
                steerChipText,
                nextButtonHeight: nextRect ? Math.round(nextRect.height * 10) / 10 : null,
                nextButtonRight: nextRect ? Math.round(nextRect.right * 10) / 10 : null,
                speakButtonHeight: speakRect ? Math.round(speakRect.height * 10) / 10 : null,
                dataTheme: docEl.getAttribute('data-theme'),
            };
        }"""
    )


def collect_svg_collision_audit(page: Page) -> Dict[str, Any]:
    return page.evaluate(
        """() => {
            const svg = document.querySelector('[data-testid="vexflow-score-container"] svg');
            if (!svg) {
                return {
                    svgPresent: false,
                    barCount: 0,
                    notesPerBar: [],
                    maxNotesPerBar: 0,
                    barlineOverflows: [],
                    fingeringCollisions: [],
                    fingeringSelfOverlaps: [],
                    belowTextCollisions: [],
                    fingeringCount: 0,
                    belowTextCount: 0,
                };
            }

            const pad = 0.5;
            const rectsOverlap = (a, b, tol = pad) =>
                a.width > 0 &&
                a.height > 0 &&
                b.width > 0 &&
                b.height > 0 &&
                a.left + tol < b.right &&
                a.right - tol > b.left &&
                a.top + tol < b.bottom &&
                a.bottom - tol > b.top;

            const overlapMetrics = (a, b) => ({
                overlapW: Math.round(Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * 10) / 10,
                overlapH: Math.round(Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) * 10) / 10,
            });

            // 1. Walk .vf-stave and .vf-stavenote in DOM order to map notes -> measure
            const ordered = Array.from(svg.querySelectorAll('.vf-stave, .vf-stavenote'));
            let currentMeasureIdx = -1;
            let currentStaveRect = null;
            const notesPerBar = [];
            const barlineOverflows = [];

            for (const el of ordered) {
                if (el.classList.contains('vf-stave')) {
                    currentMeasureIdx += 1;
                    currentStaveRect = el.getBoundingClientRect();
                    notesPerBar.push(0);
                } else if (el.classList.contains('vf-stavenote') && currentMeasureIdx >= 0 && currentStaveRect) {
                    const noteIdx = notesPerBar[currentMeasureIdx];
                    notesPerBar[currentMeasureIdx] = noteIdx + 1;

                    // Measure actual notehead glyphs (.vf-notehead > path:first-of-type)
                    const headPaths = Array.from(el.querySelectorAll('.vf-notehead > path:first-of-type'));
                    const heads = headPaths.length > 0 ? headPaths : Array.from(el.querySelectorAll('.vf-notehead'));
                    for (const h of heads) {
                        const hr = h.getBoundingClientRect();
                        if (hr.width === 0 || hr.height === 0) continue;
                        if (hr.right > currentStaveRect.right + 0.5 || hr.left < currentStaveRect.left - 0.5) {
                            barlineOverflows.push({
                                measureIdx: currentMeasureIdx,
                                noteIdx,
                                noteLeft: Math.round(hr.left * 10) / 10,
                                noteRight: Math.round(hr.right * 10) / 10,
                                staveLeft: Math.round(currentStaveRect.left * 10) / 10,
                                staveRight: Math.round(currentStaveRect.right * 10) / 10,
                                overflowPx: Math.round((hr.right - currentStaveRect.right) * 10) / 10,
                            });
                        }
                    }
                }
            }

            // 2. Collect obstacle boxes: all paths inside .vf-stavenote (noteheads, stems, flags,
            //    ledger lines, articulations/spiccato wedges/staccato dots, accidentals) + .vf-beam paths
            const notePaths = [];
            svg.querySelectorAll('.vf-stavenote').forEach((sn) => {
                sn.querySelectorAll('path').forEach((p) => {
                    const r = p.getBoundingClientRect();
                    if (r.width > 0 && r.height > 0) {
                        const isModifier = Boolean(p.closest('.vf-notehead')) && p !== p.closest('.vf-notehead').querySelector('path');
                        notePaths.push({
                            type: isModifier ? 'articulation_or_modifier' : 'note_or_stem',
                            rect: r,
                        });
                    }
                });
            });
            svg.querySelectorAll('.vf-beam path').forEach((bp) => {
                const r = bp.getBoundingClientRect();
                if (r.width > 0 && r.height > 0) {
                    notePaths.push({ type: 'beam', rect: r });
                }
            });

            // 3. Check .vf-fingering boxes against beams, articulations, noteheads, stems, and each other
            const fingerEls = Array.from(svg.querySelectorAll('.vf-fingering')).map((el) => ({
                text: (el.textContent || '').trim(),
                rect: el.getBoundingClientRect(),
            })).filter((f) => f.rect.width > 0 && f.rect.height > 0);

            const fingeringCollisions = [];
            for (const f of fingerEls) {
                for (const obs of notePaths) {
                    if (rectsOverlap(f.rect, obs.rect, pad)) {
                        fingeringCollisions.push({
                            fingeringText: f.text,
                            targetType: obs.type,
                            ...overlapMetrics(f.rect, obs.rect),
                        });
                    }
                }
            }

            const fingeringSelfOverlaps = [];
            for (let i = 0; i < fingerEls.length; i++) {
                for (let j = i + 1; j < fingerEls.length; j++) {
                    if (rectsOverlap(fingerEls[i].rect, fingerEls[j].rect, 2.0)) {
                        fingeringSelfOverlaps.push({
                            a: fingerEls[i].text,
                            b: fingerEls[j].text,
                            ...overlapMetrics(fingerEls[i].rect, fingerEls[j].rect),
                        });
                    }
                }
            }

            // 4. Check below-staff dynamic & expression text (.vf-dynamic, .vf-expression) against notehead/note/beam boxes
            const belowEls = Array.from(svg.querySelectorAll('.vf-dynamic, .vf-expression')).map((el) => ({
                text: (el.textContent || '').trim(),
                className: el.getAttribute('class') || '',
                rect: el.getBoundingClientRect(),
            })).filter((b) => b.rect.width > 0 && b.rect.height > 0);

            const belowTextCollisions = [];
            for (const b of belowEls) {
                for (const obs of notePaths) {
                    if (rectsOverlap(b.rect, obs.rect, pad)) {
                        belowTextCollisions.push({
                            text: b.text,
                            className: b.className,
                            targetType: obs.type,
                            ...overlapMetrics(b.rect, obs.rect),
                        });
                    }
                }
            }

            return {
                svgPresent: true,
                barCount: notesPerBar.length,
                notesPerBar,
                maxNotesPerBar: notesPerBar.length ? Math.max(...notesPerBar) : 0,
                barlineOverflows,
                fingeringCollisions,
                fingeringSelfOverlaps,
                belowTextCollisions,
                fingeringCount: fingerEls.length,
                belowTextCount: belowEls.length,
            };
        }"""
    )


def save_shot(page: Page, filename: str) -> str:
    out_path = SCREENSHOT_DIR / filename
    page.screenshot(path=str(out_path))
    shutil.copy2(out_path, BRAIN_SCREENSHOT_DIR / filename)
    return str(out_path)


def run_qa() -> int:
    if not DIST_DIR.exists():
        print(f"ERROR: dist directory not found at {DIST_DIR}", file=sys.stderr)
        return 1

    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    BRAIN_SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)

    server = start_static_server(DIST_DIR, PORT)
    console_errors: List[str] = []
    page_errors: List[str] = []
    failed_requests: List[str] = []
    assertions: List[Dict[str, Any]] = []
    captures: Dict[str, Any] = {}

    def record_assert(name: str, passed: bool, details: Any = None) -> None:
        assertions.append({"name": name, "passed": bool(passed), "details": details})
        status = "PASS" if passed else "FAIL"
        print(f"[{status}] {name}: {details}")

    def assert_svg_clean(label: str, audit: Dict[str, Any]) -> None:
        record_assert(
            f"{label} SVG: zero barline notehead overflows",
            audit["svgPresent"] and len(audit["barlineOverflows"]) == 0,
            {
                "barCount": audit["barCount"],
                "maxNotesPerBar": audit["maxNotesPerBar"],
                "overflows": audit["barlineOverflows"][:5],
            },
        )
        record_assert(
            f"{label} SVG: zero fingering/articulation/beam overlaps",
            audit["svgPresent"]
            and len(audit["fingeringCollisions"]) == 0
            and len(audit["fingeringSelfOverlaps"]) == 0,
            {
                "fingeringCount": audit["fingeringCount"],
                "collisions": audit["fingeringCollisions"][:5],
                "selfOverlaps": audit["fingeringSelfOverlaps"][:5],
            },
        )
        record_assert(
            f"{label} SVG: zero below-staff dynamic/cresc. overlaps with notes",
            audit["svgPresent"] and len(audit["belowTextCollisions"]) == 0,
            {
                "belowTextCount": audit["belowTextCount"],
                "collisions": audit["belowTextCollisions"][:5],
            },
        )

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(
                viewport={"width": 1024, "height": 1366},
                device_scale_factor=2,
            )
            page = context.new_page()

            def on_console(msg: Any) -> None:
                if msg.type == "error":
                    console_errors.append(msg.text)

            def on_pageerror(err: Any) -> None:
                page_errors.append(str(err))

            def on_requestfailed(req: Any) -> None:
                # Ignore external Google Fonts failures only if offline, but log them separately
                url = req.url
                if "127.0.0.1" in url or "localhost" in url:
                    failed_requests.append(f"{req.method} {url}: {req.failure}")

            page.on("console", on_console)
            page.on("pageerror", on_pageerror)
            page.on("requestfailed", on_requestfailed)

            # ------------------------------------------------------------------
            # 1. 01_ipad13_portrait_sheet.png (1024x1366)
            # ------------------------------------------------------------------
            page.goto(BASE_URL, wait_until="domcontentloaded")
            wait_for_score_svg(page, 450)
            m01 = collect_score_metrics(page)
            a01 = collect_svg_collision_audit(page)
            shot01 = save_shot(page, "01_ipad13_portrait_sheet.png")
            captures["01_ipad13_portrait_sheet"] = {"path": shot01, "metrics": m01, "svgAudit": a01}

            record_assert(
                "01: scrollHeight <= innerHeight (1024x1366)",
                m01["noVerticalOverflow"] and m01["noHorizontalOverflow"],
                {"scroll": m01["scroll"], "viewport": m01["viewport"]},
            )
            record_assert(
                "01: Score Stage >= 80% viewport height",
                m01["mainHeightRatio"] >= 0.80,
                {"mainHeightRatio": m01["mainHeightRatio"], "paperHeightRatio": m01["paperHeightRatio"]},
            )
            record_assert(
                "01: SVG notation rendered with <path> and <text>",
                m01["svgPresent"] and m01["svgPathCount"] > 20 and m01["svgTextCount"] > 0,
                {"paths": m01["svgPathCount"], "texts": m01["svgTextCount"], "systems": m01["systemCount"]},
            )
            record_assert(
                "01: Clean 1-row dock (no rating pills), Next >= 52px & Speak >= 52px",
                m01["ratingButtonCount"] == 0
                and m01["dockSingleRow"]
                and m01["prevVisible"]
                and m01["steerVisible"]
                and (m01["nextButtonHeight"] or 0) >= 52
                and (m01["speakButtonHeight"] or 0) >= 52,
                {
                    "ratingButtonCount": m01["ratingButtonCount"],
                    "dockSingleRow": m01["dockSingleRow"],
                    "nextButtonHeight": m01["nextButtonHeight"],
                    "speakButtonHeight": m01["speakButtonHeight"],
                },
            )
            assert_svg_clean("01", a01)

            # ------------------------------------------------------------------
            # 2. 02_ipad13_portrait_polo_crossed.png (1024x1366)
            # ------------------------------------------------------------------
            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.click('button:has-text("Polo Crossed-Finger")')
            page.click('button[aria-label="Close practice focus drawer"]')
            page.wait_for_timeout(150)
            page.locator('button[aria-label="Next Etude"]:visible').first.click()
            wait_for_score_svg(page, 350)
            m02 = collect_score_metrics(page)
            a02 = collect_svg_collision_audit(page)
            shot02 = save_shot(page, "02_ipad13_portrait_polo_crossed.png")
            captures["02_ipad13_portrait_polo_crossed"] = {"path": shot02, "metrics": m02, "svgAudit": a02}

            record_assert(
                "02: Polo Crossed-Finger etude served",
                "Crossed-Finger DS" in m02["topPillText"] and "Polo" in m02["topPillText"],
                {"topPillText": m02["topPillText"], "etudeTitle": m02["etudeTitle"]},
            )
            assert_svg_clean("02", a02)

            # ------------------------------------------------------------------
            # 3. 03_ipad13_portrait_lh_recovery.png (1024x1366)
            # ------------------------------------------------------------------
            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.click('button:has-text("LH Recovery")')
            page.click('button[aria-label="Close practice focus drawer"]')
            wait_for_score_svg(page, 350)
            m03 = collect_score_metrics(page)
            a03 = collect_svg_collision_audit(page)
            shot03 = save_shot(page, "03_ipad13_portrait_lh_recovery.png")
            captures["03_ipad13_portrait_lh_recovery"] = {"path": shot03, "metrics": m03, "svgAudit": a03}

            record_assert(
                "03: LH Recovery active steer chip + low-strain Kreutzer study",
                "LH Recovery" in m03["steerChipText"]
                and ("Bowing" in m03["topPillText"] or "Arpeggios" in m03["topPillText"])
                and "Kreutzer" in m03["topPillText"]
                and "Kreutzer" in m03["etudeTitle"],
                {
                    "steerChipText": m03["steerChipText"],
                    "topPillText": m03["topPillText"],
                    "etudeTitle": m03["etudeTitle"],
                },
            )
            assert_svg_clean("03", a03)

            # Reset physical state back to Fresh / Auto Mix cleanly for subsequent shots
            clear_btn = page.locator('button[aria-label="Clear active steer and return to Auto Musical Mix"]')
            if clear_btn.count() > 0:
                clear_btn.click()
                page.wait_for_timeout(120)
            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.click('button:has-text("Auto Musical Mix")')
            page.click('button[aria-label="Close practice focus drawer"]')
            wait_for_score_svg(page, 250)

            # ------------------------------------------------------------------
            # 4. 04_ipad13_portrait_stage_dark.png (1024x1366)
            # ------------------------------------------------------------------
            page.click('button[aria-label="Stand Display Settings"]')
            page.wait_for_selector('div[aria-label="Stand Display and Ergonomics Settings"]', state="visible")
            page.click('button:has-text("Stage Dark")')
            page.keyboard.press("Escape")
            wait_for_score_svg(page, 300)
            m04 = collect_score_metrics(page)
            a04 = collect_svg_collision_audit(page)
            shot04 = save_shot(page, "04_ipad13_portrait_stage_dark.png")
            captures["04_ipad13_portrait_stage_dark"] = {"path": shot04, "metrics": m04, "svgAudit": a04}

            record_assert(
                "04: Stage Dark theme + warm ivory SVG ink (#EFEAE0)",
                m04["dataTheme"] == "stage" and "#EFEAE0" in m04["svgInks"],
                {"dataTheme": m04["dataTheme"], "svgInks": m04["svgInks"]},
            )
            assert_svg_clean("04", a04)

            # ------------------------------------------------------------------
            # 5. 05_ipad13_landscape_sheet.png (1366x1024)
            # ------------------------------------------------------------------
            page.click('button[aria-label="Stand Display Settings"]')
            page.wait_for_selector('div[aria-label="Stand Display and Ergonomics Settings"]', state="visible")
            page.click('button:has-text("Sheet")')
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)

            page.set_viewport_size({"width": 1366, "height": 1024})
            wait_for_score_svg(page, 400)
            m05 = collect_score_metrics(page)
            a05 = collect_svg_collision_audit(page)
            shot05 = save_shot(page, "05_ipad13_landscape_sheet.png")
            captures["05_ipad13_landscape_sheet"] = {"path": shot05, "metrics": m05, "svgAudit": a05}

            record_assert(
                "05: Landscape 1366x1024 zero overflow & 2-5 wide systems",
                m05["noVerticalOverflow"]
                and m05["noHorizontalOverflow"]
                and m05["dataTheme"] == "sheet"
                and 2 <= m05["systemCount"] <= 5,
                {
                    "scroll": m05["scroll"],
                    "viewport": m05["viewport"],
                    "systemCount": m05["systemCount"],
                    "barCount": a05["barCount"],
                    "mainHeightRatio": m05["mainHeightRatio"],
                },
            )
            assert_svg_clean("05", a05)

            # ------------------------------------------------------------------
            # 6. 06_ipad13_landscape_stand_mode.png (1366x1024)
            # ------------------------------------------------------------------
            page.keyboard.press("f")
            wait_for_score_svg(page, 350)
            m06 = collect_score_metrics(page)
            rate_pill = page.locator('button[aria-label="Rate current etude"]')
            rate_pill_hidden = rate_pill.count() == 0
            exit_pill_visible = page.locator('button[aria-label="Exit Full-Screen Stand Mode"]').is_visible()

            shot06 = save_shot(page, "06_ipad13_landscape_stand_mode.png")
            captures["06_ipad13_landscape_stand_mode"] = {
                "path": shot06,
                "metrics": m06,
                "ratePillRemoved": rate_pill_hidden,
            }

            record_assert(
                "06: Stand Mode >= 94% viewport height + clean corner pill (no Rate button)",
                m06["mainHeightRatio"] >= 0.94 and rate_pill_hidden and exit_pill_visible,
                {
                    "mainHeightRatio": m06["mainHeightRatio"],
                    "ratePillRemoved": rate_pill_hidden,
                    "exitPillVisible": exit_pill_visible,
                },
            )

            page.keyboard.press("Escape")
            wait_for_score_svg(page, 300)
            header_restored = page.locator("header").is_visible()
            record_assert("06b: Escape exits Stand Mode cleanly", header_restored, {"headerVisible": header_restored})

            # ------------------------------------------------------------------
            # 7. 07_ipad13_workout_mix_drawer.png (1024x1366)
            # ------------------------------------------------------------------
            page.set_viewport_size({"width": 1024, "height": 1366})
            wait_for_score_svg(page, 350)

            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.wait_for_timeout(200)
            workout_checks = page.evaluate(
                """() => {
                    const aside = document.querySelector('aside[aria-label="Practice Focus and Skill Radar"]');
                    const svg = aside ? aside.querySelector('svg[aria-label="6-axis violin skill mastery radar chart"]') : null;
                    const text = aside ? aside.textContent : '';
                    return {
                        circles: svg ? svg.querySelectorAll('circle').length : 0,
                        texts: svg ? Array.from(svg.querySelectorAll('text')).map(t => t.textContent.trim()) : [],
                        hasComfortLevel: text.includes('Gentle Warm-Up') && text.includes('Returning Flow') && text.includes('Athletic Conditioning') && text.includes('Virtuoso Stretch'),
                        noNumericRatingSteppers: !text.includes('Reset Ratings') && !text.includes('Lv '),
                    };
                }"""
            )
            shot07 = save_shot(page, "07_ipad13_workout_mix_drawer.png")
            captures["07_ipad13_workout_mix_drawer"] = {"path": shot07, "checks": workout_checks}

            record_assert(
                "07: Workout Mix has 6-axis radar + Comfort Level selector + zero numeric rating steppers",
                workout_checks["circles"] == 6
                and len(workout_checks["texts"]) == 6
                and workout_checks["hasComfortLevel"]
                and workout_checks["noNumericRatingSteppers"],
                workout_checks,
            )
            page.click('button[aria-label="Close practice focus drawer"]')
            page.wait_for_timeout(150)

            # ------------------------------------------------------------------
            # 8. 08_ipad13_ai_providers_drawer.png (1024x1366) — Coach Notes & Gemini Auth
            # ------------------------------------------------------------------
            page.click('button[aria-label="Journal & AI"]')
            page.wait_for_selector('aside[aria-label="Journal and Gemini AI"]', state="visible")
            page.wait_for_timeout(200)

            # First verify Coach Notes tab (holistic Short-Term & Long-Term read/edit)
            notes_check = page.evaluate(
                """() => {
                    const aside = document.querySelector('aside[aria-label="Journal and Gemini AI"]');
                    const text = aside ? aside.textContent : '';
                    return {
                        hasShortTermEditor: Boolean(aside && aside.querySelector('#short-term-notes-editor')),
                        hasRecentSessionsEditor: Boolean(aside && aside.querySelector('#recent-sessions-editor')),
                        hasLongTermEditor: Boolean(aside && aside.querySelector('#long-term-notes-editor')),
                        hasClearSession: text.includes('New Session / Clear Today'),
                        hasDownloadMd: text.includes('Download .md'),
                        hasLoadMd: text.includes('Load .md'),
                        hasDriveNote: text.includes('Google Drive / Caprice Studio / caprice-practice-notes.md'),
                    };
                }"""
            )
            # Test live editing of Short-Term Coach Notes & persisting to localStorage
            page.fill('#short-term-notes-editor', '- Focusing on relaxed Kreutzer detache today')
            page.wait_for_timeout(120)
            stored_journal_md = page.evaluate("() => localStorage.getItem('caprice_studio_journal_md_v1') || ''")
            notes_persisted = 'Focusing on relaxed Kreutzer detache today' in stored_journal_md

            # Switch to Gemini Auth tab & verify Gemini-only RAM Auth + Live Discovery
            page.click('button:has-text("Gemini Auth")')
            page.wait_for_timeout(200)

            providers_check = page.evaluate(
                """() => {
                    const aside = document.querySelector('aside[aria-label="Journal and Gemini AI"]');
                    const text = aside ? aside.textContent : '';
                    const userInp = aside ? aside.querySelector('input[autocomplete="username"]') : null;
                    const passInp = aside ? aside.querySelector('#provider-api-key[autocomplete="current-password"]') : null;
                    return {
                        hasGemini: text.includes('Google AI Studio (Gemini)'),
                        noOpenRouter: !text.includes('OpenRouter'),
                        noAnthropic: !text.includes('Anthropic'),
                        noOpenAI: !text.includes('OpenAI'),
                        noLocalOllama: !text.includes('Ollama'),
                        hasFaceIdAutofill: Boolean(userInp && userInp.value === 'caprice-studio-gemini' && passInp),
                        hasModelInput: Boolean(aside && aside.querySelector('#provider-model-id')),
                        hasFetchBtn: Array.from(aside.querySelectorAll('button')).some(b => b.textContent.includes('Fetch Models')),
                        hasGenMode: text.includes('Generation Mode'),
                        hasVoiceCapture: text.includes('Between-Etude Voice Capture'),
                    };
                }"""
            )
            shot08 = save_shot(page, "08_ipad13_ai_providers_drawer.png")
            captures["08_ipad13_ai_providers_drawer"] = {
                "path": shot08,
                "notesCheck": notes_check,
                "notesPersisted": notes_persisted,
                "geminiCheck": providers_check,
            }

            record_assert(
                "08a: Holistic Coach Notes tab (Short-Term & Long-Term editors, Clear Session, .md Download/Load)",
                all(notes_check.values()) and notes_persisted,
                {**notes_check, "notesPersisted": notes_persisted},
            )
            record_assert(
                "08b: Gemini Auth tab is Gemini-only + Face ID autofill + Fetch Models + toggles",
                all(providers_check.values()),
                providers_check,
            )
            page.click('button[aria-label="Close Journal and AI drawer"]')
            page.wait_for_timeout(150)

            # ------------------------------------------------------------------
            # 9. 09_ipad13_connect_ai_modal.png (1024x1366)
            # ------------------------------------------------------------------
            page.locator('button[aria-label="Tap to speak between etudes"]:visible').first.click()
            page.wait_for_selector('div[aria-label="Connect Google Gemini for Voice and Semantic Steering"]', state="visible")
            page.wait_for_timeout(200)

            modal_check = page.evaluate(
                """() => {
                    const dlg = document.querySelector('div[aria-label="Connect Google Gemini for Voice and Semantic Steering"]');
                    if (!dlg) return null;
                    const text = dlg.textContent || '';
                    const userInp = dlg.querySelector('input[autocomplete="username"]');
                    const keyInp = dlg.querySelector('#quick-ai-key[autocomplete="current-password"]');
                    return {
                        hasQuickKeyInput: Boolean(keyInp),
                        hasFaceIdUsername: Boolean(userInp && userInp.value === 'caprice-studio-gemini'),
                        noOpenRouter: !text.includes('OpenRouter'),
                        textareaCount: dlg.querySelectorAll('textarea').length,
                        title: dlg.querySelector('h2') ? dlg.querySelector('h2').textContent.trim() : '',
                    };
                }"""
            )
            shot09 = save_shot(page, "09_ipad13_connect_ai_modal.png")
            captures["09_ipad13_connect_ai_modal"] = {"path": shot09, "checks": modal_check}

            record_assert(
                "09: Calm 1-field Connect Google Gemini modal (Face ID autofill, zero 3rd-party options)",
                bool(modal_check)
                and modal_check["hasQuickKeyInput"]
                and modal_check["hasFaceIdUsername"]
                and modal_check["noOpenRouter"]
                and modal_check["textareaCount"] == 0,
                modal_check,
            )
            page.click('button[aria-label="Close Connect AI dialog"]')
            page.wait_for_timeout(150)

            # ------------------------------------------------------------------
            # 11 (interactive flow assertions while at 1024x1366 before resize)
            # ------------------------------------------------------------------
            # A) Comfort Level selector switches cleanly & serves fresh study
            title_before_comfort = page.locator("main h1").inner_text().strip()
            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.click('div[aria-label="Comfort Level"] button:has-text("Gentle Warm-Up")')
            page.click('button[aria-label="Close practice focus drawer"]')
            wait_for_score_svg(page, 250)
            title_after_comfort = page.locator("main h1").inner_text().strip()
            # Restore Returning Flow
            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.click('div[aria-label="Comfort Level"] button:has-text("Returning Flow")')
            page.click('button[aria-label="Close practice focus drawer"]')
            wait_for_score_svg(page, 250)

            record_assert(
                "11a: Comfort Level switch updates study cleanly without difficulty grading pills",
                title_after_comfort != title_before_comfort,
                {"before": title_before_comfort, "afterComfortSwitch": title_after_comfort},
            )

            # B) Toggle Fingerings / Bowings / Hints in Display Popover -> SVG updates without regenerating
            title_before_toggles = page.locator("main h1").inner_text().strip()
            svg_before_toggles = page.locator('[data-testid="vexflow-score-container"] svg').evaluate("el => el.outerHTML.length")

            page.click('button[aria-label="Stand Display Settings"]')
            page.wait_for_selector('div[aria-label="Stand Display and Ergonomics Settings"]', state="visible")
            page.click('div[aria-label="Stand Display and Ergonomics Settings"] button:has-text("Fingerings")')
            page.wait_for_timeout(120)
            svg_after_fingerings = page.locator('[data-testid="vexflow-score-container"] svg').evaluate("el => el.outerHTML.length")
            page.click('div[aria-label="Stand Display and Ergonomics Settings"] button:has-text("Bowings")')
            page.wait_for_timeout(120)
            svg_after_bowings = page.locator('[data-testid="vexflow-score-container"] svg').evaluate("el => el.outerHTML.length")
            page.click('div[aria-label="Stand Display and Ergonomics Settings"] button:has-text("Position Hints")')
            page.wait_for_timeout(120)
            svg_after_hints = page.locator('[data-testid="vexflow-score-container"] svg').evaluate("el => el.outerHTML.length")
            title_after_toggles = page.locator("main h1").inner_text().strip()

            # Re-enable all overlays cleanly
            page.click('div[aria-label="Stand Display and Ergonomics Settings"] button:has-text("Fingerings")')
            page.click('div[aria-label="Stand Display and Ergonomics Settings"] button:has-text("Bowings")')
            page.click('div[aria-label="Stand Display and Ergonomics Settings"] button:has-text("Position Hints")')
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)

            record_assert(
                "11b: Display overlays update SVG without regenerating etude",
                title_after_toggles == title_before_toggles
                and svg_after_fingerings != svg_before_toggles
                and svg_after_bowings != svg_after_fingerings,
                {
                    "titleUnchanged": title_after_toggles == title_before_toggles,
                    "svgLenInitial": svg_before_toggles,
                    "svgLenNoFingerings": svg_after_fingerings,
                    "svgLenNoBowings": svg_after_bowings,
                    "svgLenNoHints": svg_after_hints,
                },
            )

            # C) ArrowRight / Space advances cleanly
            title_before_keys = page.locator("main h1").inner_text().strip()
            page.keyboard.press("ArrowRight")
            wait_for_score_svg(page, 250)
            title_after_arrow = page.locator("main h1").inner_text().strip()
            # Blur any focused button so Space is handled by stand window listener
            page.evaluate("if (document.activeElement) document.activeElement.blur();")
            page.keyboard.press("Space")
            wait_for_score_svg(page, 250)
            title_after_space = page.locator("main h1").inner_text().strip()

            record_assert(
                "11c: ArrowRight and Space advance etudes cleanly",
                title_after_arrow != title_before_keys or title_after_space != title_after_arrow,
                {
                    "before": title_before_keys,
                    "afterArrowRight": title_after_arrow,
                    "afterSpace": title_after_space,
                },
            )

            # D) Bookmark an etude -> open History Drawer -> Saved tab -> verify bookmark appears
            bookmarked_title = page.locator("main h1").inner_text().strip()
            page.click('button[aria-label="Bookmark this etude"]')
            page.wait_for_timeout(120)
            page.click('button[aria-label="History & Saved Etudes"]')
            page.wait_for_selector('aside[aria-label="Session and Saved Etudes"]', state="visible")
            page.click('aside[aria-label="Session and Saved Etudes"] button:has-text("Saved")')
            page.wait_for_timeout(150)
            saved_contains_title = page.locator(
                'aside[aria-label="Session and Saved Etudes"]'
            ).inner_text().find(bookmarked_title) != -1
            page.click('button[aria-label="Close history drawer"]')
            page.wait_for_timeout(150)

            record_assert(
                "11d: Bookmark appears in History Drawer Saved tab",
                saved_contains_title,
                {"bookmarkedTitle": bookmarked_title, "foundInSaved": saved_contains_title},
            )

            # ------------------------------------------------------------------
            # 10a. 10_desktop_1440x900.png (1440x900)
            # ------------------------------------------------------------------
            page.set_viewport_size({"width": 1440, "height": 900})
            wait_for_score_svg(page, 400)
            m10 = collect_score_metrics(page)
            a10 = collect_svg_collision_audit(page)
            shot10 = save_shot(page, "10_desktop_1440x900.png")
            captures["10_desktop_1440x900"] = {"path": shot10, "metrics": m10, "svgAudit": a10}

            record_assert(
                "10a: Desktop 1440x900 zero overflow & clean notation",
                m10["noVerticalOverflow"]
                and m10["noHorizontalOverflow"]
                and m10["allDockButtonsInViewport"]
                and m10["svgPathCount"] > 20,
                {
                    "scroll": m10["scroll"],
                    "viewport": m10["viewport"],
                    "mainHeightRatio": m10["mainHeightRatio"],
                    "systems": m10["systemCount"],
                    "barCount": a10["barCount"],
                    "allDockButtonsInViewport": m10["allDockButtonsInViewport"],
                },
            )
            assert_svg_clean("10", a10)

            # ------------------------------------------------------------------
            # 10b. 11_compact_390x844.png (390x844)
            # ------------------------------------------------------------------
            page.set_viewport_size({"width": 390, "height": 844})
            wait_for_score_svg(page, 400)
            m11 = collect_score_metrics(page)
            a11 = collect_svg_collision_audit(page)
            shot11 = save_shot(page, "11_compact_390x844.png")
            captures["11_compact_390x844"] = {"path": shot11, "metrics": m11, "svgAudit": a11}

            record_assert(
                "10b: Compact 390x844 zero overflow, 1-row unclipped dock & clean notation",
                m11["noVerticalOverflow"]
                and m11["noHorizontalOverflow"]
                and m11["allDockButtonsInViewport"]
                and m11["dockSingleRow"]
                and m11["ratingButtonCount"] == 0
                and m11["mainHeightRatio"] >= 0.78
                and m11["svgPathCount"] > 20,
                {
                    "scroll": m11["scroll"],
                    "viewport": m11["viewport"],
                    "dockSingleRow": m11["dockSingleRow"],
                    "visibleDockButtonCount": m11["visibleDockButtonCount"],
                    "mainHeightRatio": m11["mainHeightRatio"],
                    "systems": m11["systemCount"],
                    "barCount": a11["barCount"],
                    "allDockButtonsInViewport": m11["allDockButtonsInViewport"],
                    "nextButtonRight": m11["nextButtonRight"],
                },
            )
            assert_svg_clean("11", a11)

            # ------------------------------------------------------------------
            # 12. Kreutzer Bowing Dense 16th-Note Etude Verification (Landscape, Portrait, Desktop)
            # ------------------------------------------------------------------
            page.set_viewport_size({"width": 1366, "height": 1024})
            wait_for_score_svg(page, 300)

            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.click('aside[aria-label="Practice Focus and Skill Radar"] button:has-text("Détaché, martelé")')
            page.click('button[aria-label="Close practice focus drawer"]')
            page.wait_for_timeout(150)

            # First check the immediately served Kreutzer Bowing etude, then advance if needed until dense 16th-note 4/4 (>= 12 notes/bar)
            a12 = collect_svg_collision_audit(page)
            if a12["maxNotesPerBar"] < 12:
                for _ in range(10):
                    page.locator('button[aria-label="Next Etude"]:visible').first.click()
                    wait_for_score_svg(page, 350)
                    candidate_audit = collect_svg_collision_audit(page)
                    if candidate_audit["maxNotesPerBar"] >= 12:
                        a12 = candidate_audit
                        break
                    a12 = candidate_audit

            m12 = collect_score_metrics(page)
            shot12 = save_shot(page, "12_dense16th_landscape.png")
            captures["12_dense16th_landscape"] = {"path": shot12, "metrics": m12, "svgAudit": a12}

            record_assert(
                "12: Dense 16th-note Kreutzer Bowing rendered in Landscape (1366x1024) with full-page bar count (16..20)",
                m12["noVerticalOverflow"]
                and m12["noHorizontalOverflow"]
                and a12["maxNotesPerBar"] >= 12
                and 16 <= a12["barCount"] <= 20,
                {
                    "etudeTitle": m12["etudeTitle"],
                    "barCount": a12["barCount"],
                    "maxNotesPerBar": a12["maxNotesPerBar"],
                    "systems": m12["systemCount"],
                    "scroll": m12["scroll"],
                    "viewport": m12["viewport"],
                },
            )
            assert_svg_clean("12_dense16th_landscape", a12)

            # 13. Same Dense 16th-note Kreutzer Bowing in 13" iPad Portrait (1024x1366)
            page.set_viewport_size({"width": 1024, "height": 1366})
            wait_for_score_svg(page, 400)
            m13 = collect_score_metrics(page)
            a13 = collect_svg_collision_audit(page)
            shot13 = save_shot(page, "13_dense16th_portrait.png")
            captures["13_dense16th_portrait"] = {"path": shot13, "metrics": m13, "svgAudit": a13}

            record_assert(
                "13: Dense 16th-note Kreutzer Bowing clean in Portrait (1024x1366)",
                m13["noVerticalOverflow"]
                and m13["noHorizontalOverflow"]
                and a13["maxNotesPerBar"] >= 12
                and 16 <= a13["barCount"] <= 20,
                {
                    "etudeTitle": m13["etudeTitle"],
                    "barCount": a13["barCount"],
                    "maxNotesPerBar": a13["maxNotesPerBar"],
                    "systems": m13["systemCount"],
                    "scroll": m13["scroll"],
                    "viewport": m13["viewport"],
                },
            )
            assert_svg_clean("13_dense16th_portrait", a13)

            # 14. Same Dense 16th-note Kreutzer Bowing in Desktop (1440x900)
            page.set_viewport_size({"width": 1440, "height": 900})
            wait_for_score_svg(page, 400)
            m14 = collect_score_metrics(page)
            a14 = collect_svg_collision_audit(page)
            shot14 = save_shot(page, "14_dense16th_desktop.png")
            captures["14_dense16th_desktop"] = {"path": shot14, "metrics": m14, "svgAudit": a14}

            record_assert(
                "14: Dense 16th-note Kreutzer Bowing clean in Desktop (1440x900)",
                m14["noVerticalOverflow"]
                and m14["noHorizontalOverflow"]
                and a14["maxNotesPerBar"] >= 12
                and 16 <= a14["barCount"] <= 20,
                {
                    "etudeTitle": m14["etudeTitle"],
                    "barCount": a14["barCount"],
                    "maxNotesPerBar": a14["maxNotesPerBar"],
                    "systems": m14["systemCount"],
                    "scroll": m14["scroll"],
                    "viewport": m14["viewport"],
                },
            )
            assert_svg_clean("14_dense16th_desktop", a14)

            # ------------------------------------------------------------------
            # 15. Page-Fit Dynamic Bar Count: Spacious Polo Double Stops (1024x1366)
            # ------------------------------------------------------------------
            page.set_viewport_size({"width": 1024, "height": 1366})
            wait_for_score_svg(page, 300)
            dense_portrait_bars = 24
            for _ in range(10):
                page.locator('button[aria-label="Next Etude"]:visible').first.click()
                wait_for_score_svg(page, 350)
                aud = collect_svg_collision_audit(page)
                if aud["maxNotesPerBar"] >= 12:
                    dense_portrait_bars = aud["barCount"]
                    break
                dense_portrait_bars = aud["barCount"]

            page.click('button[aria-label="Practice Focus & Skill Radar"]')
            page.wait_for_selector('aside[aria-label="Practice Focus and Skill Radar"]', state="visible")
            page.click('aside[aria-label="Practice Focus and Skill Radar"] button:has-text("Singing 3rds")')
            page.click('button[aria-label="Close practice focus drawer"]')
            page.wait_for_timeout(150)
            wait_for_score_svg(page, 400)
            m15 = collect_score_metrics(page)
            a15 = collect_svg_collision_audit(page)
            shot15 = save_shot(page, "15_pagefit_polo_portrait.png")
            captures["15_pagefit_polo_portrait"] = {"path": shot15, "metrics": m15, "svgAudit": a15}

            record_assert(
                "15: Page-fit spacious Polo Double Stops fills Portrait page (24..32 bars, > dense 16th bars)",
                m15["noVerticalOverflow"]
                and m15["noHorizontalOverflow"]
                and 24 <= a15["barCount"] <= 32
                and dense_portrait_bars <= 20
                and a15["barCount"] > dense_portrait_bars,
                {
                    "poloTitle": m15["etudeTitle"],
                    "poloBarCount": a15["barCount"],
                    "densePortraitBarCount": dense_portrait_bars,
                    "systems": m15["systemCount"],
                },
            )
            assert_svg_clean("15_pagefit_polo_portrait", a15)

            # ------------------------------------------------------------------
            # 16. New Session / Clear Today inside Journal & AI Drawer (archives into Recent Sessions)
            # ------------------------------------------------------------------
            page.click('button[aria-label="Journal & AI"]')
            page.wait_for_selector('aside[aria-label="Journal and Gemini AI"]', state="visible")
            page.click('aside[aria-label="Journal and Gemini AI"] button:has-text("New Session / Clear Today")')
            page.wait_for_timeout(200)
            cleared_toast_visible = page.locator('div[role="status"]:has-text("New session started")').is_visible()
            short_term_val = page.locator('#short-term-notes-editor').input_value()
            recent_val = page.locator('#recent-sessions-editor').input_value()
            page.click('button[aria-label="Close Journal and AI drawer"]')
            wait_for_score_svg(page, 250)

            record_assert(
                "16: New Session / Clear Today archives 1-line summary to Recent Sessions & resets Today",
                cleared_toast_visible
                and "Warming up cleanly" in short_term_val
                and "Focusing on relaxed Kreutzer detache today" in recent_val,
                {
                    "clearedToastVisible": cleared_toast_visible,
                    "shortTermVal": short_term_val,
                    "recentVal": recent_val,
                },
            )

            # ------------------------------------------------------------------
            # 17. TopBar 2-Way Studio | Classics Toggle (Verbatim PD Reference Excerpts)
            # ------------------------------------------------------------------
            page.locator('header div[aria-label="Repertoire Source"] button:has-text("Classics")').click()
            wait_for_score_svg(page, 350)
            m17 = collect_score_metrics(page)
            a17 = collect_svg_collision_audit(page)
            no_urtext_badge = page.locator('header:has-text("Urtext PD")').count() == 0
            page.locator('header div[aria-label="Repertoire Source"] button:has-text("Studio")').click()
            wait_for_score_svg(page, 350)
            m17_studio = collect_score_metrics(page)

            record_assert(
                "17: TopBar Studio | Classics toggle switches cleanly between verbatim PD Classics & Studio (no Urtext PD badge)",
                no_urtext_badge
                and m17["svgPresent"]
                and a17["barCount"] >= 16
                and m17["etudeTitle"] != m17_studio["etudeTitle"],
                {
                    "classicsTitle": m17["etudeTitle"],
                    "classicsBars": a17["barCount"],
                    "studioTitle": m17_studio["etudeTitle"],
                    "noUrtextBadge": no_urtext_badge,
                },
            )
            assert_svg_clean("17_classics_pd", a17)

            # Console & PageError check
            record_assert(
                "Zero console.error",
                len(console_errors) == 0,
                {"count": len(console_errors), "errors": console_errors},
            )
            record_assert(
                "Zero pageerror",
                len(page_errors) == 0,
                {"count": len(page_errors), "errors": page_errors},
            )
            record_assert(
                "Zero local failed requests",
                len(failed_requests) == 0,
                {"count": len(failed_requests), "requests": failed_requests},
            )

            browser.close()
    finally:
        server.shutdown()
        server.server_close()

    all_passed = all(a["passed"] for a in assertions)
    report = {
        "baseUrl": BASE_URL,
        "allPassed": all_passed,
        "consoleErrorCount": len(console_errors),
        "pageErrorCount": len(page_errors),
        "consoleErrors": console_errors,
        "pageErrors": page_errors,
        "failedLocalRequests": failed_requests,
        "assertions": assertions,
        "captures": captures,
    }

    report_path = SCREENSHOT_DIR / "qa-report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    shutil.copy2(report_path, BRAIN_SCREENSHOT_DIR / "qa-report.json")
    print(f"\nReport written to {report_path} (allPassed={all_passed})")
    return 0 if all_passed else 2


if __name__ == "__main__":
    raise SystemExit(run_qa())
