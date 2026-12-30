"""Opt-in browser fixture against built Megan: MEGAN_URL=http://localhost:3000 python tests/connectors-browser.py.
Intercepts all connector requests; never accesses live OAuth, database or provider APIs.
"""
import json, os
from playwright.sync_api import sync_playwright
base=os.environ["MEGAN_URL"].rstrip("/")
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.getenv("CHROMIUM","/tmp/chromium"),args=["--no-sandbox"])
    for width in (1440,390):
        page=browser.new_page(viewport={"width":width,"height":850})
        calls=[]
        connected=[]
        def api(route):
            request=route.request
            if request.method=="GET":
                route.fulfill(json={"signedIn":True,"accountId":"fixture-owner","googleConfigured":False,"connected":connected})
                return
            body=json.loads(request.post_data)
            assert body["expectedAccountId"]=="fixture-owner"
            calls.append(body)
            if body["action"]=="connect-github":
                connected.append("github")
                route.fulfill(json={"saved":True})
            elif body["action"]=="read":
                route.fulfill(json={"items":[{"title":"fixture/repo","detail":"metadata only"}]})
            elif body["action"]=="disconnect":
                connected.clear()
                route.fulfill(json={"disconnected":True})
            elif body["action"]=="mcp-discover":
                route.fulfill(json={"tools":[{"name":"search","description":"Fixture tool"}]})
            else:
                route.fulfill(status=400,json={"error":"Unexpected operation"})
        page.route(base+"/api/connectors",api)
        page.goto(base+"/connectors")
        page.get_by_text("SETUP REQUIRED",exact=True).first.wait_for()
        page.get_by_role("button",name="Connect GitHub").click()
        page.get_by_label("Token",exact=True).fill("github_pat_"+"X"*35)
        page.get_by_label("I selected read-only repository access.").check()
        page.get_by_role("button",name="Save encrypted token").click()
        page.get_by_role("button",name="Read results").click()
        page.get_by_text("fixture/repo",exact=True).wait_for()
        page.get_by_role("button",name="Disconnect").click()
        page.get_by_role("button",name="Connect GitHub").wait_for()
        assert page.get_by_text("fixture/repo",exact=True).count()==0
        page.get_by_role("button",name="Discover documentation tools").click()
        page.get_by_text("Fixture tool",exact=True).wait_for()
        assert [c["action"] for c in calls]==["connect-github","read","disconnect","mcp-discover"]
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.close()
    browser.close()
print("Connector desktop/mobile fixtures passed")
