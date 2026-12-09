"""Compare a standard summary slot with an MCP replacement on each supported page."""
import os
import re
from playwright.sync_api import sync_playwright

BASE = os.environ.get("TEST_BASE", "http://localhost:3000")
STYLE = """el => {
  const card = el.closest('.card-sheen');
  const rect = card.getBoundingClientRect();
  return [el, card.querySelector('p + p, [data-slot="card-header"] + div > span')]
    .map(node => {
      const css = getComputedStyle(node), box = node.getBoundingClientRect();
      return [css.fontFamily, css.fontSize, css.fontWeight, css.lineHeight,
              css.textTransform, css.letterSpacing, css.textAlign,
              box.x - rect.x, box.y - rect.y];
    });
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH"))
    page = browser.new_page(viewport={"width": 1440, "height": 900}, locale="en-US")
    for path, api, title in [
        ("journal", "journal", "According to Daily Bias"),
        ("trades", "trades", "Trade win %"),
        ("missed", "workspace/missed", "Extended to 2R %"),
    ]:
        def replace_slot(route):
            response = route.fetch()
            payload = response.json()
            payload["blocks"] = [None, None, dict(title="Total realized R", value=40.53,
                                                  unit="R", sensitive=False), None]
            route.fulfill(response=response, json=payload)

        page.goto(f"{BASE}/{path}", wait_until="networkidle")
        baseline = page.get_by_text(title, exact=True).evaluate(STYLE)
        pattern = re.compile(rf"/api/{re.escape(api)}(?:\?.*)?$")
        page.route(pattern, replace_slot)
        page.reload(wait_until="networkidle")
        custom = page.get_by_text("Total realized R", exact=True)
        assert custom.evaluate(STYLE) == baseline, path
        assert custom.locator("xpath=ancestor::div[contains(@class,'card-sheen')]").get_by_text(
            "40.53 R", exact=True).is_visible(), path
        page.unroute(pattern)
        print(f"{path}: title and value typography and position match")
    browser.close()
