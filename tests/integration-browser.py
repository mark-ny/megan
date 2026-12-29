"""Integrated workspace smoke test. Only synthetic local fixture responses; no provider keys or network.
Run with MEGAN_INTEGRATION_URL pointed at a local production build and CHROMIUM_PATH set.
"""
import json, os, re
from playwright.sync_api import sync_playwright
BASE=os.environ.get("MEGAN_INTEGRATION_URL","http://127.0.0.1:4094")
CHROMIUM=os.environ.get("CHROMIUM_PATH","/tmp/chromium")
KEY="sk-or-v1-"+"a"*32
def json_body(value):return json.dumps(value,separators=(",",":"))
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=CHROMIUM,headless=True,args=["--no-sandbox"])
    for width,height in [(1440,900),(390,844),(320,700)]:
        ctx=browser.new_context(viewport={"width":width,"height":height},reduced_motion="reduce")
        page=ctx.new_page();errors=[];calls=[];unexpected=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        def intercept(route):
            request=route.request
            if request.url.startswith(BASE+"/api/chat"):
                b=request.post_data_json;calls.append(b)
                if b.get("stream"):
                    events=[{"type":"route","provider":"openrouter","modelId":"fixture/model:free","fallback":False,"reasoning":False},
                        {"type":"delta","content":"Verified **fixture** response."},
                        {"type":"done","provider":"openrouter","modelId":"fixture/model:free","latency":0.15,"truncated":False}]
                    route.fulfill(status=200,content_type="application/x-ndjson",body="".join(json_body(x)+"\n" for x in events))
                else:route.fulfill(status=200,content_type="application/json",body=json_body({"reply":"Comparison fixture","latency":0.1,"provider":"openrouter","modelId":"fixture/model:free"}))
            elif request.url.startswith(BASE+"/api/agents/draft"):
                unexpected.append("Unrequested agent model draft");route.abort()
            elif request.url.startswith(BASE):
                route.continue_()
            elif request.url.startswith("data:") or request.url.startswith("blob:"):
                route.continue_()
            else:
                unexpected.append(request.url);route.abort()
        page.route("**/*",intercept)
        page.goto(BASE.rstrip('/')+'/workspace',wait_until="networkidle")
        page.get_by_role("heading",name=re.compile("Think.*And build",re.S)).wait_for()
        assert page.locator(".core-poster").is_visible()
        def nav(label):
            if width<=760:page.get_by_role("button",name="Open navigation").click()
            page.get_by_role("navigation",name="Main navigation").get_by_role("button",name=label,exact=True).click()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),(width,label)
        nav("Knowledge")
        page.locator("#knowledge-files").set_input_files([
          {"name":"test-notes.txt","mimeType":"text/plain","buffer":b"Project emerald: selected evidence alpha.\nKeep this exact source."},
          {"name":"other-notes.txt","mimeType":"text/plain","buffer":b"UNSELECTED_FIXTURE_DO_NOT_SEND"}])
        page.get_by_text("2 sources imported.",exact=True).wait_for()
        page.get_by_role("textbox",name="Search document text").fill("emerald")
        page.get_by_role("checkbox",name=re.compile("Select")).check()
        page.get_by_role("button",name="Attach 1 excerpt").click()
        assert page.locator(".staged-context").is_visible()
        page.locator(".staged-context summary").click()
        assert "selected evidence alpha" in page.locator(".staged-context pre").inner_text()
        assert "UNSELECTED_FIXTURE_DO_NOT_SEND" not in page.locator(".staged-context pre").inner_text()
        assert not calls
        page.get_by_role("textbox",name="Message Megan").fill("Summarize the selected evidence.")
        page.get_by_role("button",name="Send message").click()
        page.get_by_role("dialog").wait_for()
        page.get_by_label("OpenRouter",exact=True).fill(KEY)
        page.get_by_role("button",name="Apply connections").click()
        page.get_by_role("button",name="Send message").click()
        page.get_by_text("Verified fixture response.").wait_for()
        page.locator(".staged-context").wait_for(state="detached")
        assert len(calls)==1 and calls[0]["stream"]
        assert len(calls[0]["context"])==1 and "selected evidence alpha" in calls[0]["context"][0]["text"]
        assert calls[0]["messages"][-1]["content"]=="Summarize the selected evidence."
        assert "selected evidence alpha" not in calls[0].get("systemPrompt","")
        assert "UNSELECTED_FIXTURE_DO_NOT_SEND" not in json_body(calls[0])
        assert "selected evidence alpha" not in (page.evaluate("sessionStorage.getItem('megan_tasks_v2_byok')") or "")
        assert KEY not in page.evaluate("JSON.stringify(sessionStorage)")
        nav("Artifacts")
        page.get_by_role("heading",name="Build, preview, export.").wait_for()
        src=page.get_by_role("textbox",name="Artifact source")
        src.fill("<h1>Megan fixture artifact</h1><script>top.location='https://fixture.invalid/attack'</script><img src='https://fixture.invalid/img'>")
        page.get_by_role("button",name="Update preview").click()
        iframe=page.locator('iframe[title="Static artifact preview"]')
        assert iframe.get_attribute("sandbox")==""
        page.frame_locator('iframe[title="Static artifact preview"]').get_by_role("heading",name="Megan fixture artifact").wait_for()
        assert iframe.evaluate("f=>f.contentDocument===null")
        # oversized context rejected with clear notice, user source remains intact
        src.fill("<p>"+("X"*9000)+"</p>")
        page.get_by_role("button",name="Use as chat draft").click()
        page.get_by_text("Source was not attached; your artifact is unchanged.").wait_for()
        assert len(src.input_value())>8000
        src.fill("<h1>Short artifact source</h1>")
        page.get_by_role("button",name="Use as chat draft").click()
        page.get_by_role("button",name="Remove Artifact excerpt").wait_for()
        assert len(calls)==1
        page.get_by_role("button",name="Remove Artifact excerpt").click()
        assert not page.locator(".staged-context").count()
        nav("Agents")
        page.get_by_label("What should the team work on?").fill("Create a researched website plan for a local studio.")
        page.get_by_text("Include explicit review of a proposed external action",exact=True).click()
        page.get_by_role("button",name="Create team plan").click()
        page.get_by_role("button",name="Run reviewed plan").click()
        page.get_by_role("button",name="Approve preparation").wait_for()
        page.get_by_role("button",name="Approve preparation").click()
        page.get_by_text("Drafts ready for your review. No external action was executed.").wait_for()
        assert len(calls)==1
        nav("Compare models")
        page.get_by_role("combobox",name="Model A").select_option("openrouter/free")
        page.get_by_role("combobox",name="Model B").select_option("openrouter/free")
        page.get_by_role("textbox",name="Comparison prompt").fill("Compare a fictional answer.")
        page.get_by_role("button",name="Run both").click()
        page.locator(".compare-output").filter(has_text="Comparison fixture").nth(1).wait_for()
        assert len(calls)==3 and all(not c.get("context") for c in calls[1:])
        nav("Model library")
        page.get_by_role("textbox",name="Search models").fill("Free Models Router")
        assert page.locator(".model-card").count()==1
        page.get_by_role("button",name="Use model").click()
        assert page.get_by_role("textbox",name="Message Megan").is_visible()
        assert not errors,errors
        assert not unexpected,unexpected
        print(f"{width}×{height}: cross-module attachment, streaming, safety, agents and Compare PASS",flush=True)
        ctx.close()
    browser.close()
