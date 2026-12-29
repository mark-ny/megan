"""Verify actual server public-asset cache headers and the private owner gate.
Run against a local production build, optionally with MEGAN_WORKSPACE_PASSWORD
set to a disposable test password in the SERVER process (never the test).
"""
import urllib.request,urllib.error,os
base=os.environ.get('MEGAN_STATIC_QA_URL','http://127.0.0.1:4155')
private=os.environ.get('MEGAN_STATIC_QA_PRIVATE')=='1'
proxy=urllib.request.build_opener(urllib.request.ProxyHandler({}))
def head(path):
    try:
        with proxy.open(urllib.request.Request(base+path,method='HEAD'),timeout=15) as r:
            return r.status,r.headers
    except urllib.error.HTTPError as e:return e.code,e.headers
for file,limit in [
    ('/megan-template/i7dPIFZifjKcF5UAWdDRYEF8RQ.woff2','max-age=31536000'),
    ('/megan-template/hero.jpg','max-age=3600'),
    ('/megan-template/optimized/v1/hero-mobile.mp4','max-age=31536000'),
]:
    code,h=head(file)
    assert code==200,(file,code)
    assert limit in h.get('Cache-Control',''),(file,h)
for path in ['/','/workspace','/image','/reasoning','/video','/api/account','/api/health']:
    code,h=head(path)
    if private:
        assert code==401,(path,code)
        assert 'no-store' in h.get('Cache-Control',''),(path,h)
    else:
        assert code==200,(path,code)
        if path.startswith('/api/'):
            assert 'immutable' not in h.get('Cache-Control',''),(path,h)
print('Public assets use bounded browser caching; page/account access gates unchanged.',flush=True)
