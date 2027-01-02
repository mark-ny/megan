import os,base64
from urllib.parse import urlparse,parse_qs,unquote
from playwright.sync_api import sync_playwright
base=os.environ.get("MEGAN_TEST_ORIGIN","http://localhost:4158")
png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAUAAAADCAIAAADUVFKvAAAAFElEQVR4nGPk33eHAQkwMaACdD4ATFEBr8JHtdwAAAAASUVORK5CYII=")
accounts={"current":"alice"}
saved={}
calls={"generate":0,"save":0,"external":0}
reject_first={"value":True}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path="/tmp/chromium",headless=True,args=["--no-sandbox"])
    def account(r):
        owner=accounts["current"]
        r.fulfill(json={"configured":True,"user":{"id":owner,"email":owner+"@example.test"} if owner else None,"keys":{"openrouter":False,"cloudflare":bool(owner)},"vaultAvailable":bool(owner)})
    def catalog(r):r.fulfill(json={"checkedAt":"2026-12-31T00:00:00Z","freeCount":0,"models":[]})
    def generate(r):
        calls["generate"]+=1
        r.fulfill(body=png,content_type="image/png")
    def images(r):
        q=parse_qs(urlparse(r.request.url).query); owner=q.get("accountId",[None])[0]; image_id=q.get("id",[None])[0]
        if owner!=accounts["current"] or not owner:
            r.fulfill(status=409,json={"error":"Account changed"});return
        k=(owner,image_id); method=r.request.method
        if method=="POST":
            calls["save"]+=1
            assert r.request.post_data_buffer==png
            assert r.request.headers["content-type"]=="image/png"
            assert unquote(r.request.headers["x-megan-image-model"])=="Cloudflare / FLUX.1-schnell"
            if reject_first["value"]:
                reject_first["value"]=False
                r.fulfill(status=503,json={"error":"Private image storage temporarily unavailable."});return
            saved[k]={"id":image_id,"model":"Cloudflare / FLUX.1-schnell","description":"Fixture image","mime":"image/png","width":5,"height":3,"bytes":len(png),"digest":"fixture","createdAt":"2026-12-31T00:00:00Z"}
            r.fulfill(status=201,json={"image":saved[k]})
        elif method=="DELETE":
            saved.pop(k,None);r.fulfill(json={"deleted":True})
        elif image_id:
            if k not in saved:r.fulfill(status=404,json={"error":"Not found"})
            else:r.fulfill(body=png,content_type="image/png")
        else:r.fulfill(json={"images":[v for (owner_id,_),v in saved.items() if owner_id==owner],"limits":{"count":20,"totalBytes":24000000,"imageBytes":4000000}})
    def drive(r):
        calls["external"]+=1
        assert r.request.post_data_buffer==png
        r.fulfill(json={"saved":{"id":"mock-drive-id","name":"megan-image.png","url":"https://drive.google.com/open?id=mock-drive-id","mimeType":"image/png"}})
    def new_page():
        page=browser.new_page(viewport={"width":1280,"height":900})
        page.route("**/api/account",account)
        page.route("**/api/image/models",catalog)
        page.route("**/api/image/cloudflare",generate)
        page.route("**/api/account/images**",images)
        page.route("**/api/connectors",lambda r:r.fulfill(json={"signedIn":True,"accountId":accounts["current"],"googleConfigured":True,"driveSaveConnected":True}))
        page.route("**/api/connectors/drive-save",drive)
        return page
    page=new_page()
    page.goto(base+"/image")
    page.get_by_text("Use my saved Cloudflare connection").wait_for()
    page.get_by_placeholder("A cinematic architectural concept, glass and concrete, soft morning light…").fill("A small original fixture")
    page.get_by_text("I checked that this is a Workers Free account").click()
    page.get_by_text("I checked today's remaining allowance").click()
    page.get_by_role("button",name="Generate with FLUX").click()
    page.get_by_alt_text("Generated image preview").wait_for()
    page.get_by_text("Image not saved to your account.",exact=True).wait_for()
    assert calls=={"generate":1,"save":1,"external":0}
    # Retry only the bytes that already arrived, not the model.
    page.get_by_role("button",name="Retry image save").click()
    page.get_by_text("Saved privately to your account.",exact=True).wait_for()
    assert calls=={"generate":1,"save":2,"external":0}
    assert len(saved)==1
    stored_id=next(iter(saved))[1]
    assert page.evaluate("document.querySelector('img[alt=\"Generated image preview\"]').naturalWidth")==5
    page.get_by_role("button",name="Saved images",exact=True).click()
    page.get_by_role("button",name="Open image").wait_for()
    assert page.get_by_text("5 × 3",exact=False).is_visible()
    with page.expect_download() as info:page.get_by_role("button",name="Download saved image").click()
    assert info.value.suggested_filename=="megan-"+stored_id+".png"
    assert open(info.value.path(),"rb").read()==png
    # Drive is opt-in and sends exactly the current Blob only after second confirmation.
    page.get_by_role("button",name="Save to Drive",exact=True).click()
    page.get_by_role("button",name="Save file to Drive").wait_for()
    assert calls["external"]==0
    page.get_by_role("button",name="Save file to Drive").click()
    page.get_by_text("Saved to the Megan folder in your Google Drive.",exact=True).wait_for()
    assert calls["external"]==1
    # Simulate a fresh browser on the same account.
    fresh=new_page();fresh.goto(base+"/image")
    fresh.get_by_role("button",name="Saved images",exact=True).click()
    fresh.get_by_role("button",name="Open image").click()
    fresh.get_by_alt_text("Generated image preview").wait_for()
    fresh.get_by_text("Saved privately to your account.",exact=True).wait_for()
    assert calls["generate"]==1 and calls["save"]==2
    # A different signed-in account sees no saved images/preview.
    accounts["current"]="bob"
    other=new_page();other.goto(base+"/image")
    other.get_by_role("button",name="Saved images",exact=True).click()
    other.get_by_text("No saved images yet.",exact=True).wait_for()
    assert other.get_by_alt_text("Generated image preview").count()==0
    accounts["current"]="alice";fresh.reload()
    fresh.get_by_role("button",name="Saved images",exact=True).click()
    fresh.on("dialog",lambda d:d.accept())
    fresh.get_by_role("button",name="Delete saved image").click()
    fresh.get_by_text("No saved images yet.",exact=True).wait_for()
    assert len(saved)==0 and calls["generate"]==1
    # Independent normal path: a succeeding first upload requires no save click.
    fresh.get_by_placeholder("A cinematic architectural concept, glass and concrete, soft morning light…").fill("Second fixture")
    fresh.get_by_text("I checked that this is a Workers Free account").click()
    fresh.get_by_text("I checked today's remaining allowance").click()
    fresh.get_by_role("button",name="Generate with FLUX").click()
    fresh.get_by_text("Saved privately to your account.",exact=True).wait_for()
    assert len(saved)==1 and calls["generate"]==2 and calls["save"]==3 and calls["external"]==1
    fresh.set_viewport_size({"width":390,"height":844})
    assert fresh.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    assert fresh.evaluate("Object.keys(localStorage).length + Object.keys(sessionStorage).length")==0
    browser.close()
    print("Generated image browser: automatic save, failure retry of original bytes, reload/device restore, account isolation, explicit Drive export, deletion, no browser-secret persistence, mobile passed.")
