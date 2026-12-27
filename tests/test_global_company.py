import copy
from datetime import date
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

import global_company as g

AS_OF=date(2026,12,27)
ASML,NVO,SAP,TM,TSM=g.UNIVERSE
ACC="0000000001-26-000001"
ACC2="0000000001-26-000002"

def fact(value, **changes):
    return {"start":"2025-01-01","end":"2025-12-31","filed":"2026-04-01","accn":ACC,"form":"20-F","val":value,**changes}

def source(issuer, tags, alternate=None):
    def pack(tags):
        return {tag:{"units":units} for tag,units in tags.items()}
    tx={issuer.taxonomy:pack(tags)}
    if alternate:
        for taxonomy,entries in alternate.items():
            tx[taxonomy]=pack(entries)
    return json.dumps({"cik":issuer.cik,"entityName":issuer.ticker+" fixture only","facts":tx}).encode()

def tag(issuer,*rows):
    return {issuer.currency:list(rows)}

def make(issuer,op,cap,*,capex_tag=None):
    capex_tag=capex_tag or g.CAPEX[issuer.taxonomy][-1][0]
    return source(issuer,{g.CFO[issuer.taxonomy]:tag(issuer,*op),capex_tag:tag(issuer,*cap)})

def latest(raw,issuer):
    return g.parse_company(raw,issuer,AS_OF)["annual"][-1]

class GlobalLedgerTests(unittest.TestCase):
    def test_local_currency_and_exact_usgaap(self):
        raw=source(ASML,{g.GAAP_CFO:{"EUR":[fact(120)],"USD":[fact(1000)]},
                         g.GAAP_PPE:{"EUR":[fact(20)],"USD":[fact(50)]}})
        r=g.parse_company(raw,ASML,AS_OF)
        self.assertEqual(r["currency"],"EUR")
        self.assertEqual(r["taxonomy"],"us-gaap")
        self.assertEqual(r["annual"][-1]["free_cash_flow_proxy"],100)
        self.assertEqual(r["source_sha256"],hashlib.sha256(raw).hexdigest())
        self.assertEqual(r["source_url"],"https://data.sec.gov/api/xbrl/companyfacts/CIK0000937966.json")
        self.assertEqual(r["latest_period_age_days"],361)

    def test_ifrs_currency_and_no_intangible_addition(self):
        raw=source(NVO,{g.IFRS_CFO:tag(NVO,fact(120)),g.IFRS_PPE:tag(NVO,fact(20)),
                        "PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities":tag(NVO,fact(5))})
        r=latest(raw,NVO)
        self.assertEqual(r["free_cash_flow_proxy"],100)
        self.assertEqual(r["cash_capital_outlay"]["tag"],g.IFRS_PPE)
        self.assertEqual(r["capex_scope"],"cash-ppe")

    def test_broad_aggregate_is_preferred_not_summed(self):
        raw=source(SAP,{g.IFRS_CFO:tag(SAP,fact(120)),g.IFRS_BROAD:tag(SAP,fact(30)),g.IFRS_PPE:tag(SAP,fact(20))})
        r=latest(raw,SAP)
        self.assertEqual(r["free_cash_flow_proxy"],90)
        self.assertEqual(r["capex_scope"],"broad-noncurrent-assets")
        gaap=source(ASML,{g.GAAP_CFO:tag(ASML,fact(120)),g.GAAP_BROAD:tag(ASML,fact(40)),g.GAAP_PPE:tag(ASML,fact(20))})
        self.assertEqual(latest(gaap,ASML)["free_cash_flow_proxy"],80)
        self.assertEqual(latest(gaap,ASML)["capex_scope"],"productive-assets")

    def test_conflicting_broad_amount_is_unknown_not_narrower_fallback(self):
        raw=source(SAP,{g.IFRS_CFO:tag(SAP,fact(120)),g.IFRS_BROAD:tag(SAP,fact(30),fact(40)),
                        g.IFRS_PPE:tag(SAP,fact(20))})
        r=latest(raw,SAP)
        self.assertIsNone(r["free_cash_flow_proxy"])
        self.assertIsNone(r["cash_capital_outlay"])
        self.assertEqual(r["cash_capital_outlay_tag"],g.IFRS_BROAD)

    def test_same_accession_is_required_no_older_fallback(self):
        r=latest(make(NVO,[fact(120),fact(130,filed="2026-04-02",accn=ACC2)], [fact(20)]),NVO)
        self.assertEqual(r["accession"],ACC2)
        self.assertIsNone(r["free_cash_flow_proxy"])
        self.assertEqual(r["operating_cash_flow"]["value"],130)
        r=latest(make(NVO,[fact(120)],[fact(20),fact(30,filed="2026-04-02",accn=ACC2)]),NVO)
        self.assertIsNone(r["operating_cash_flow"])
        self.assertIsNone(r["free_cash_flow_proxy"])

    def test_ambiguous_same_day_accessions_withheld(self):
        raw=make(NVO,[fact(120),fact(130,accn=ACC2)],[fact(20)])
        with self.assertRaisesRegex(ValueError,"ambiguous"):
            g.parse_company(raw,NVO,AS_OF)

    def test_conflicting_duplicate_or_negative_capex_fails_closed(self):
        for bad in [fact(-20),fact(True),fact("20"),fact(None)]:
            with self.subTest(bad=bad):
                self.assertIsNone(latest(make(NVO,[fact(120)],[bad]),NVO)["free_cash_flow_proxy"])
        self.assertIsNone(latest(make(NVO,[fact(120),fact(121)],[fact(20)]),NVO)["free_cash_flow_proxy"])
        self.assertEqual(latest(make(NVO,[fact(120),fact(120)],[fact(20),fact(20)]),NVO)["free_cash_flow_proxy"],100)
        self.assertEqual(latest(make(NVO,[fact(-20)],[fact(10)]),NVO)["free_cash_flow_proxy"],-30)

    def test_legacy_taxonomy_or_translated_usd_never_substituted(self):
        raw=source(TM,{g.IFRS_CFO:{"JPY":[fact(120)]},g.IFRS_PPE:{"USD":[fact(20)]},
                    "PurchaseOfIntangibleAssetsClassifiedAsInvestingActivities":{"JPY":[fact(5)]}},
                   {"us-gaap":{g.GAAP_CFO:{"JPY":[fact(120)]},g.GAAP_PPE:{"JPY":[fact(20)]}}})
        r=g.parse_company(raw,TM,AS_OF)
        self.assertEqual(r["status"],"incomplete")
        self.assertIsNone(r["annual"][-1]["free_cash_flow_proxy"])
        self.assertIsNone(r["annual"][-1]["cash_capital_outlay_tag"])

    def test_reject_quarterly_malformed_and_future_facts(self):
        raw=make(NVO,[fact(120),fact(150,start="2025-09-30"),fact(200,filed="2027-02-01",accn=ACC2),
                      fact(190,form="10-K"),fact(170,start="2025-02-30"),fact(180,accn="bad")],
                 [fact(20)])
        self.assertEqual(latest(raw,NVO)["free_cash_flow_proxy"],100)

    def test_stale_is_distinct_from_availability(self):
        old={"start":"2024-01-01","end":"2024-12-31","filed":"2025-04-01"}
        r=g.parse_company(make(TSM,[fact(120,**old)],[fact(20,**old)]),TSM,AS_OF)
        self.assertEqual(r["status"],"available")
        self.assertEqual(r["latest_period_status"],"past-age-window")
        self.assertEqual(r["latest_period_age_days"],726)
        self.assertIn("outside",r["warnings"][0])
        self.assertEqual(r["annual"][-1]["free_cash_flow_proxy"],100)

    def test_11_observation_history_limits_and_scope_change(self):
        ops,caps,broad=[],[],[]
        for i in range(12):
            y=2014+i
            d={"start":f"{y}-01-01","end":f"{y}-12-31","filed":f"{y+1}-03-01"}
            ops.append(fact(120,**d))
            caps.append(fact(20,**d))
            if i>=10:broad.append(fact(30,**d))
        raw=source(SAP,{g.IFRS_CFO:tag(SAP,*ops),g.IFRS_PPE:tag(SAP,*caps),g.IFRS_BROAD:tag(SAP,*broad)})
        r=g.parse_company(raw,SAP,AS_OF)
        self.assertEqual(len(r["annual"]),11)
        self.assertEqual(r["annual"][0]["end"],"2015-12-31")
        self.assertTrue(any("scope changed" in w for w in r["warnings"]))

    def test_missing_or_wrong_identity_does_not_corrupt_other_rows(self):
        with tempfile.TemporaryDirectory() as dir:
            f=Path(dir)
            f.joinpath("mosaic-sec-ASML.json").write_bytes(make(ASML,[fact(120)],[fact(20)]))
            f.joinpath("mosaic-sec-NVO.json").write_bytes(make(ASML,[fact(120)],[fact(20)]))
            payload=g.build_ledger(f,AS_OF)
        a,n,*_=payload["companies"]
        self.assertEqual(a["status"],"available")
        self.assertEqual(n["status"],"unavailable")
        self.assertIsNone(n["name"])
        self.assertIsNotNone(n["source_sha256"])
        self.assertEqual(len(payload["companies"]),5)

    def test_validate_ledger_detects_tampered_scope_currency_and_math(self):
        with tempfile.TemporaryDirectory() as dir:
            f=Path(dir)
            f.joinpath("mosaic-sec-ASML.json").write_bytes(make(ASML,[fact(120)],[fact(20)]))
            p=g.build_ledger(f,AS_OF)
        for kind in ("currency","value","scope","tag"):
            t=copy.deepcopy(p);r=t["companies"][0]["annual"][-1]
            if kind=="currency": t["companies"][0]["currency"]="USD"
            elif kind=="value": r["free_cash_flow_proxy"]+=1
            elif kind=="scope":r["capex_scope"]="productive-assets"
            elif kind=="tag":r["operating_cash_flow"]["tag"]=g.IFRS_CFO
            with self.subTest(kind=kind):
                with self.assertRaises(ValueError):g.validate_ledger(t)

    def test_retained_real_sample_ledger_valid_and_actual_results(self):
        # Immutable derived sample from observed cached 20-F Company Facts.
        p=json.loads((Path(__file__).parent / "fixtures" / "global-company-sample-ledger.json").read_text())
        g.validate_ledger(p)
        expected={"ASML":("EUR",11084900000,"cash-ppe"),
                  "NVO":("DKK",58962000000,"cash-ppe"),
                  "SAP":("EUR",8417000000,"broad-noncurrent-assets"),
                  "TM":("JPY",None,None),"TSM":("TWD",870170600000,"cash-ppe")}
        for c in p["companies"]:
            r=c["annual"][-1]
            self.assertEqual((c["currency"],r["free_cash_flow_proxy"],r["capex_scope"]),expected[c["ticker"]])
        self.assertEqual(p["companies"][3]["status"],"incomplete")
        self.assertEqual(p["companies"][4]["latest_period_status"],"past-age-window")

if __name__=="__main__":
    unittest.main()
