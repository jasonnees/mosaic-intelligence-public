"""Capture immutable, as-retrieved public research observations (not ALFRED vintages)."""
from __future__ import annotations
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
from nyfed_reference_rights import reference_rate_rights, reference_rate_csv_fields, present_vintage

# Only vetted public official level series, not proprietary equities/index histories.
SERIES = ('SOFR','DGS10','TDSP','DRSFRMACBS','DRCLACBS','DRCCLACBS','HOUST','MSACSR')
CONTEXT = ('household-stress.json','global-sovereign.json','corporate-valuation.json')


def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False,ensure_ascii=False).encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def instant(value):
    result = datetime.fromisoformat(value.replace('Z','+00:00'))
    if result.tzinfo is None:
        raise ValueError('Timestamp must include timezone')
    return result.astimezone(timezone.utc)


def capture(data_dir, archive_dir):
    data_dir,archive_dir = Path(data_dir),Path(archive_dir)
    manifest_raw=(data_dir/'manifest.json').read_bytes()
    manifest=json.loads(manifest_raw)
    generated=manifest['generated']
    instant(generated)
    def read(name):
        raw=(data_dir/name).read_bytes()
        if digest(raw)!=manifest['files'][name]:
            raise ValueError('Manifest digest mismatch: '+name)
        payload=json.loads(raw)
        if payload['generated']!=generated:
            raise ValueError('Release mismatch: '+name)
        return payload
    catalog=read('catalog.json')
    if catalog.get('mode') != 'scheduled':
        raise ValueError('Do not archive offline fixtures as source vintages')
    series={}
    for sid in SERIES:
        i=next(i for i in catalog['indicators'] if i['series_id']==sid)
        if i['transform']!='level' or i['reliability']!='official':
            raise ValueError('Unqualified vintage series: '+sid)
        source=read('series/'+sid+'.json')
        if source['series_id']!=sid:
            raise ValueError('Vintage series mismatch')
        rights = reference_rate_rights(sid)
        if rights is not None and (i.get('reference_rate_rights') != rights or source.get('reference_rate_rights') != rights
                                   or i.get('source_url') != 'https://fred.stlouisfed.org/series/' + sid):
            raise ValueError('Missing or mismatched New York Fed reference-rate attribution: '+sid)
        series[sid]={'source_url':i['source_url'],'unit':i['unit'],
                     'retrieved':i['retrieved'],'live_ok':i['live_ok'],
                     'observation':i['observation'],'points':[
                         {'date':p['date'],'value':p[sid]} for p in source['points']]}
        if rights is not None:
            series[sid]['reference_rate_rights'] = rights
    contexts={name:read(name) for name in CONTEXT if name in manifest['files']}
    payload={'schema':1,'release_generated':generated,'captured_at':datetime.now(timezone.utc).isoformat(),'manifest_sha256':digest(manifest_raw),
             'scope':'As retrieved by Mosaic; not first-published or historical point-in-time data before capture began.',
             'series':series,'contexts':contexts}
    if instant(payload['captured_at']) < instant(generated):
        raise ValueError('Capture predates its release')
    content_hash=digest(canonical(payload))
    envelope={'sha256':content_hash,'payload':payload}
    archive_dir.mkdir(parents=True,exist_ok=True)
    target=archive_dir/(content_hash+'.json')
    try:
        with target.open('xb') as fp:
            fp.write(canonical(envelope)+b'\n')
    except FileExistsError:
        if load_capture(target)!=payload:
            raise ValueError('Existing immutable capture differs')
    return target


def load_capture(path):
    path=Path(path)
    envelope=json.loads(path.read_bytes())
    payload=envelope['payload']
    if digest(canonical(payload))!=envelope['sha256'] or path.stem!=envelope['sha256'] or payload['schema']!=1:
        raise ValueError('Vintage capture digest mismatch')
    if instant(payload['captured_at']) < instant(payload['release_generated']):
        raise ValueError('Capture predates its release')
    return payload


def as_of(directory, cutoff):
    cutoff=instant(cutoff)
    eligible=[]
    for path in Path(directory).glob('*.json'):
        payload=load_capture(path)
        captured=instant(payload['captured_at'])
        if captured<=cutoff:
            eligible.append((captured,payload))
    if not eligible:
        return None
    latest=max(t for t,_ in eligible)
    candidates=[p for t,p in eligible if t==latest]
    if any(p!=candidates[0] for p in candidates):
        raise ValueError('Ambiguous as-of capture')
    return candidates[0]


def observations(capture):
    rows={}
    for sid,series in capture['series'].items():
        # Failed feeds do not provide valid revised observations.
        if series['live_ok'] is True:
            rows[sid]={p['date']:p['value'] for p in series['points']}
    for filename,context in capture['contexts'].items():
        for metric in context['metrics']:
            if metric['source_sha256'] and not metric['error']:
                rows[filename+'/'+metric['id']]={p['date']:p['value'] for p in metric['points']}
    return rows


def compare(older,newer):
    if instant(older['captured_at'])>=instant(newer['captured_at']):
        raise ValueError('Compare requires strictly ordered captures')
    a,b=observations(older),observations(newer)
    changes=[]
    for sid in sorted(a.keys()|b.keys()):
        if sid not in a or sid not in b:
            changes.append({'series':sid,'kind':'source_unavailable_or_not_captured','date':None,'before':None,'after':None, **reference_rate_csv_fields(sid)})
            continue
        for d in sorted(a[sid].keys()|b[sid].keys()):
            left,right=a[sid].get(d),b[sid].get(d)
            if d not in a[sid]:
                kind='new_observation'
            elif d not in b[sid]:
                kind='removed_observation'
            elif left!=right:
                kind='revision' if left is not None and right is not None else 'missingness_changed'
            else:
                continue
            changes.append({'series':sid,'kind':kind,'date':d,'before':left,'after':right, **reference_rate_csv_fields(sid)})
    return changes


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    sub=cli.add_subparsers(dest='command',required=True)
    a=sub.add_parser('capture');a.add_argument('--data-dir',type=Path,required=True);a.add_argument('--archive-dir',type=Path,required=True)
    a=sub.add_parser('as-of');a.add_argument('--archive-dir',type=Path,required=True);a.add_argument('--cutoff',required=True)
    a=sub.add_parser('compare');a.add_argument('older',type=Path);a.add_argument('newer',type=Path)
    args=cli.parse_args()
    if args.command=='capture':
        print(capture(args.data_dir,args.archive_dir))
    elif args.command=='as-of':
        print(json.dumps(present_vintage(as_of(args.archive_dir,args.cutoff)),indent=2,allow_nan=False))
    else:
        print(json.dumps(compare(load_capture(args.older),load_capture(args.newer)),indent=2,allow_nan=False))

if __name__=='__main__':
    main()
