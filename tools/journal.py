"""Reference journal written from Horizon transaction bodies. Test accounts only."""
import json, pathlib, re, sqlite3, sys, urllib.request
from stellar_sdk import Network, TransactionEnvelope, scval, Address, Asset

def require(ok, label):
    if not ok:
        raise ValueError(label)

def read_tx(h, manifest):
    require(re.fullmatch('[a-f0-9]{64}', h), 'hash')
    with urllib.request.urlopen('https://horizon-testnet.stellar.org/transactions/'+h, timeout=35) as response:
        data=json.loads(response.read(1000000))
    require(data['successful'] is True and data['hash']==h,'Horizon confirmation')
    tx=TransactionEnvelope.from_xdr(data['envelope_xdr'],Network.TESTNET_NETWORK_PASSPHRASE)
    require(tx.hash_hex()==h and len(tx.transaction.operations)==1,'envelope mismatch')
    call=tx.transaction.operations[0].host_function.invoke_contract
    require(call.function_name.sc_symbol==b'transfer','operation')
    token=Asset.native().contract_id(Network.TESTNET_NETWORK_PASSPHRASE)
    require(Address.from_xdr_sc_address(call.contract_address).address==token,'token')
    sender,recipient,amount=call.args
    require(scval.from_address(sender).address==manifest['sender'],'sender')
    return scval.from_address(recipient).address,scval.from_int128(amount)

def run_folder(run_id):
    # A run is named by its id (run3); data/runs.json gives its folder. A new run not yet listed is in data/runs/<id>.
    root=pathlib.Path(__file__).resolve().parent.parent
    listed=[r['folder'] for r in json.loads((root/'data'/'runs.json').read_text(encoding='utf-8')) if r['id']==run_id]
    return root/(listed[0] if listed else 'data/runs/'+run_id)

def run():
    require(re.fullmatch('run-[0-9]{1,15}|run[0-9]{1,15}',sys.argv[1]),'run directory')
    base=run_folder(sys.argv[1])
    read=lambda n:json.loads((base/(n+'.json')).read_text())
    m=read('input')
    db=sqlite3.connect(':memory:')
    db.executescript('CREATE TABLE routes(w TEXT PRIMARY KEY, customer TEXT UNIQUE); CREATE TABLE postings(tx TEXT PRIMARY KEY,customer TEXT, units INTEGER);')
    db.executemany('INSERT INTO routes VALUES(?,?)',[(r['w'],r['customer']) for r in read('routes')])
    for h in reversed(m['hashes'][1:]):
        w,units=read_tx(h,m)
        require(units>0,'amount')
        cur=db.execute('INSERT INTO postings SELECT ?,customer,? FROM routes WHERE w=?',(h,units,w))
        require(cur.rowcount==1,'unmapped recipient')
    rows=[dict(hash=h,customer=c,units=str(u)) for h,c,u in db.execute('SELECT tx,customer,units FROM postings ORDER BY customer')]
    print(rows)
    if '--record' in sys.argv:
        with (base/'journal.json').open('x') as f:
            json.dump(rows,f,indent=2)
    else:
        require(rows==read('journal'),'journal changed')
if __name__=='__main__':
    run()
