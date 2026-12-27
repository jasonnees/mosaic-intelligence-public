#!/usr/bin/env python3
"""Independently reconcile retained sample values to locally cached source facts."""
import argparse
import hashlib
import json
from pathlib import Path

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
from global_company import validate_ledger


def verify(sample, directory):
    payload=json.loads(sample.read_text())
    validate_ledger(payload)
    entries=0
    for c in payload["companies"]:
        raw=(directory/f'mosaic-sec-{c["ticker"]}.json').read_bytes()
        if hashlib.sha256(raw).hexdigest()!=c["source_sha256"]:
            raise ValueError(f'{c["ticker"]}: original cached byte digest differs')
        original=json.loads(raw)
        if original["cik"]!=c["cik"] or original["entityName"]!=c["name"]:
            raise ValueError("source identity differs")
        taxonomy=original["facts"][c["taxonomy"]]
        for a in c["annual"]:
            for label in ("operating_cash_flow","cash_capital_outlay"):
                f=a[label]
                if f is None:
                    continue
                candidates=taxonomy[f["tag"]]["units"][c["currency"]]
                identity=tuple(a[k] for k in ("start","end","filed","accession","form"))
                exact=[r["val"] for r in candidates if tuple(r.get(k) for k in ("start","end","filed","accn","form"))==identity]
                if not exact or set(exact)!={f["value"]}:
                    raise ValueError(f'{c["ticker"]} {a["end"]} {label}: exact source fact not reconciled')
                entries+=1
        a=c["annual"][-1] if c["annual"] else {}
        print(c["ticker"],c["currency"],a.get("end"),a.get("free_cash_flow_proxy"),c["latest_period_status"])
    print(f"Verified {entries} reported CFO/cash-capital-outlay values against exact cached source identities.")


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sample",type=Path,required=True)
    parser.add_argument("--source-dir",type=Path,required=True)
    args=parser.parse_args()
    verify(args.sample,args.source_dir)
