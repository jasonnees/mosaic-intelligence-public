"""Send fixed-recipient operational alerts via the protected Cloudflare monitor."""
import argparse
import json
import os
from urllib.parse import urlparse
from urllib.request import Request, build_opener, HTTPRedirectHandler

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--channel',choices=['security','deployment','automation','browser'],required=True)
    parser.add_argument('--issue',action='append',default=[])
    args=parser.parse_args()
    url=os.environ.get('MONITOR_URL','').rstrip('/')
    token=os.environ.get('MONITOR_WEBHOOK_TOKEN','')
    if not url or not token:
        raise SystemExit('Email alert delivery is not configured: MONITOR_URL and MONITOR_WEBHOOK_TOKEN are required.')
    parsed=urlparse(url)
    if parsed.scheme!='https' or parsed.username or parsed.password:
        raise SystemExit('Monitor URL must use HTTPS without embedded credentials.')
    try:
        request=Request(url+'/notify',headers={'Authorization':'Bearer '+token,'Content-Type':'application/json','User-Agent':'MosaicIncome-Alerts/1.0'},
            data=json.dumps({'channel':args.channel,'issues':args.issue}).encode(),method='POST')
        with build_opener(NoRedirect).open(request,timeout=30) as response:
            if response.status!=200:raise ValueError('Delivery failed')
            result=json.load(response)
        print('Alert delivery accepted.' if result.get('sent') else 'Alert state recorded; no duplicate email needed.')
    except Exception:
        raise SystemExit('Alert delivery failed. Check the monitor configuration and provider logs; no credentials were logged.') from None

if __name__=='__main__':main()
