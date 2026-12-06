import json
f=r'C:\Users\drons\.claude\projects\C--Users-drons-Documents-Project-TA-NFT-Marketplace\c60e38d1-d177-4f7a-9e9f-19c5aa8d920d\tool-results\mcp-b860ed2f-d514-4a3c-9e9a-d9af17c6799a-read_doc-1796481640359-kbxhsm.txt'
d=json.load(open(f,encoding='utf-8'))['content']
print(d['revisionId'])
def walk(tabs):
    for t in tabs:
        yield t
        yield from walk(t.get('childTabs',[]))
for t in walk(d['tabs']):
    for e in t['documentTab']['body']['content']:
        p=e.get('paragraph')
        if not p: continue
        s=''.join(r.get('textRun',{}).get('content','') for r in p['elements'])
        if 150000<e['startIndex']<181000 and any(k in s for k in ('QR','challenge','Challenge','clientData','passkey','WebAuthn','tanda tangan')):
            print(e['startIndex'],e['endIndex'],s)
            print('---')
