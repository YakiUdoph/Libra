from pathlib import Path
import sqlite3, json
directory=Path(__file__).resolve().parent.parent/'data'/'runs'/'2026-12-19-run3'
load=lambda f:json.loads((directory/(f+'.json')).read_text())
planned=[(h,r['customer'],r['units']) for h,r in zip(load('input')['hashes'][1:],load('routes'), strict=True)]
observed=load('journal')
conn=sqlite3.connect(':memory:')
conn.execute('CREATE TABLE expected (hash TEXT, customer TEXT, units TEXT)')
conn.execute('CREATE TABLE posted (hash TEXT, customer TEXT, units TEXT)')
conn.executemany('INSERT INTO expected VALUES (?,?,?)',planned)
for label,rows in [('baseline',observed),('controlled swap',[dict(r,customer='B' if r['customer']=='A' else 'A') for r in observed])]:
 conn.execute('DELETE FROM posted')
 conn.executemany('INSERT INTO posted VALUES (:hash,:customer,:units)',rows)
 result=conn.execute('SELECT e.hash, e.customer, p.customer FROM expected e JOIN posted p ON e.hash=p.hash WHERE e.customer<>p.customer OR e.units<>p.units').fetchall()
 print(label,len(result),'discrepancies',[(x[1],x[2]) for x in result])
 assert len(result)==(0 if label=='baseline' else 2)
