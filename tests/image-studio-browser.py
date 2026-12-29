import os,base64,json
from playwright.sync_api import sync_playwright
base=os.environ.get("MEGAN_TEST_ORIGIN","http://localhost:4132")
png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ8sAAAAASUVORK5CYII=")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path="/tmp/chromium",headless=True,args=["--no-sandbox"])
    page=browser.new_page(viewport={"width":1280,"height":900})
    calls=[]
    page.route("**/api/account",lambda r:r.fulfill(json={"user":None,"keys":{"openrouter":False}}))
    page.route("**/api/image/models",lambda r:r.fulfill(json={"checkedAt":"2026-12-29T00:00:00Z","freeCount":0,"models":[{"id":"example/image","name":"Example image","freeVariant":False,"ratios":["1:1","16:9"]}]}))
    page.route("**/api/image/quote",lambda r:r.fulfill(json={"quoteId":"mock-hash","modelId":"example/image","ratio":"1:1","providerTag":"mock","providerName":"Mock","estimatedUsd":0.04,"resolution":"1K","free":False,"checkedAt":"2026-12-29T00:00:00Z"}))
    def generate(r):
        calls.append((r.request.url,r.request.post_data_json))
        r.fulfill(body=png,content_type="image/png")
    page.route("**/api/image/cloudflare",generate)
    page.route("**/api/image",generate)
    page.goto(base+"/image")
    page.get_by_role("heading",name="Image Studio.").wait_for()
    page.get_by_label("Cloudflare account ID").fill("a"*32)
    page.get_by_label("Workers AI API token").fill("synthetic_token_"+"X"*20)
    page.get_by_placeholder("A cinematic architectural concept, glass and concrete, soft morning light…").fill("Sample test image")
    assert page.get_by_role("button",name="Generate with FLUX").is_disabled()
    page.get_by_text("I checked that this is a Workers Free account").click()
    assert page.get_by_role("button",name="Generate with FLUX").is_disabled()
    page.get_by_text("I checked today's remaining allowance").click()
    page.get_by_role("button",name="Generate with FLUX").click()
    page.get_by_alt_text("Generated image preview").wait_for()
    assert len(calls)==1 and calls[0][1]["confirmFreePlan"] and calls[0][1]["confirmRemainingAllowance"]
    assert page.get_by_role("button",name="Generate with FLUX").is_disabled()
    with page.expect_download() as info:page.get_by_role("link",name="Download").click()
    assert info.value.suggested_filename=="megan-image.png"
    page.get_by_role("button",name="OpenRouter").click()
    page.get_by_text("No free image-output variants").wait_for()
    page.get_by_role("button",name="Show paid models").click()
    page.get_by_label("Image model").select_option("example/image")
    page.get_by_label("OpenRouter key (session only)").fill("sk-or-v1-"+"z"*32)
    page.get_by_role("button",name="Check one-image quote").click()
    assert page.get_by_role("button",name="Generate one image").is_disabled()
    page.get_by_text("I approve this estimated charge").click()
    page.get_by_role("button",name="Generate one image").click()
    page.get_by_text("Quoted estimate: $0.0400").wait_for()
    assert len(calls)==2 and calls[1][1]["approval"]["paidConfirmed"]
    assert page.evaluate("Object.keys(localStorage).length + Object.keys(sessionStorage).length")==0
    page.set_viewport_size({"width":390,"height":844})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    browser.close()
    print("Image Studio browser: explicit Free checks, live free empty state, paid quote consent, preview/download, no stored keys, mobile layout passed.")
