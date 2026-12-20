"""Queue conflict-isolation regression: separate date, latest revision, independent track."""
import unittest
from pathlib import Path
from scratch_queue import select
DAY='2026-12-20'
def record(slug,h,stamp,date=DAY):
    return Path(slug+'-'+h+'.json'),dict(date=date,slug=slug,raw_sha256=h*64,cipher_sha256='f'*64,path='private-ingest/test.enc',notice_at=date+'T'+stamp+'Z')
class ScratchConflictIsolation(unittest.TestCase):
    def test_latest_conflict_isolated(self):
        old=[record('belmont-park','a','10:00:00'),record('belmont-park','b','10:00:00')]
        other=record('oaklawn-park','c','10:00:00')
        for rows in [old+[other],[other]+old[::-1]]:
            holds=[]
            self.assertEqual(select(rows,DAY,holds),[other[0]])
            self.assertEqual(holds,['belmont-park'])
    def test_newer_revision_supersedes_old_conflict(self):
        old=[record('belmont-park','a','10:00:00'),record('belmont-park','b','10:00:00')]
        other=record('oaklawn-park','c','10:00:00')
        new=record('belmont-park','d','11:00:00')
        for rows in [old+[other,new],[new,other]+old[::-1]]:
            holds=[]
            self.assertEqual(set(select(rows,DAY,holds)),{other[0],new[0]})
            self.assertEqual(holds,[])
    def test_previous_day_excluded(self):
        other=record('oaklawn-park','c','10:00:00')
        holds=[]
        self.assertEqual(select([record('belmont-park','a','10:00:00','2026-12-19'),record('belmont-park','b','10:00:00','2026-12-19'),other],DAY,holds),[other[0]])
        self.assertEqual(holds,[])
if __name__=='__main__':unittest.main()
