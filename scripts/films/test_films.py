"""Offline film publication and stale-review checks against disposable repos."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
import films


class FilmTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        old = films.ROOT
        self.addCleanup(setattr, films, 'ROOT', old)
        films.ROOT = Path(tmp.name)
        self.git = films.git
        self.git('init', '-q', '-b', 'main')
        self.git('init', '-q', '--bare', 'upstream')
        self.git('remote', 'add', 'origin', str(films.ROOT / 'upstream'))
        self.git('-c','user.name=Test','-c','user.email=test@example.org',
                 'commit','-qm','test','--allow-empty')
        self.git('push', '-q', 'origin', 'HEAD:main')
        (films.ROOT / 'other').write_text('unrelated')
        self.git('add', 'other')
        self.initial = self.git('write-tree')
        self.note = dict(version=257, title={'he':'דוגמה'},changes={'en':['Example']})
        self.jobs = {}
        self.source = {'android':[self.note]}
        films.reconcile(self.jobs, self.source)
        self.p = 'android/257/public'
        self.b = 'android/257/beta'

    def test_staging(self):
        jobs = self.jobs
        films.deliver(jobs, {(self.p,1): b'public', (self.b,1): b'beta'}, 'he')
        def listing(lane):
            return json.loads(films.catalog(jobs,'android',lane))['clips']
        self.assertTrue(listing('beta'))
        self.assertFalse(listing('public'))
        self.assertTrue(listing('review'))
        self.assertFalse(json.loads(films.catalog(jobs,'web','public'))['clips'])
        report = ('Genie release film v1\n' + self.p + '\nrevision 1\nasset ' +
                  films.digest(b'public') + '\ndecision approve\n')
        films.decide(jobs, report)
        self.assertTrue(listing('public'))
        films.decide(jobs, report.replace('approve','revise')+'private-comment')
        self.assertFalse(listing('public'))
        self.assertNotIn(b'private-comment', films.pack(jobs))
        self.assertEqual(jobs[self.p]['revision'], 2)
        with self.assertRaises(ValueError):
            films.decide(jobs, report)
        with self.assertRaises(ValueError):
            films.deliver(jobs, {(self.p,1): b'bad'}, 'en')
        films.decide(jobs, 'Genie release film v1\n'+self.p+'\nrevision 2\nasset notes\ndecision omit')
        self.assertIn(257, json.loads(films.catalog(jobs,'android','public'))['omitted'])
        self.assertTrue(listing('beta'))
        self.note.update(stage='stable')
        films.reconcile(jobs,self.source)
        self.assertEqual(jobs[self.p]['state'],'omitted')
        self.note['changes']['en'].append('Corrected')
        films.reconcile(jobs,self.source)
        self.assertEqual(jobs[self.p]['revision'],3)
        self.assertFalse(listing('beta'))

    def test_race(self):
        jobs = self.jobs
        self.assertTrue(films.publish(None,jobs,[]))
        base = films.remote(films.BRANCH)
        self.assertTrue(films.publish(base,jobs,[]))
        self.assertEqual(films.remote(films.BRANCH),base)
        films.deliver(jobs,{(self.b,1):b'first'},'both')
        self.assertTrue(films.publish(base,jobs,[b'first']))
        winner = films.remote(films.BRANCH)
        other = json.loads(self.git('show',base+':queue.json'))
        films.deliver(other,{(self.p,1):b'second'},'en')
        self.assertFalse(films.publish(base,other,[b'second']))
        merged = json.loads(self.git('show',winner+':queue.json'))
        films.deliver(merged,{(self.p,1):b'second'},'en')
        self.assertTrue(films.publish(winner,merged,[b'second']))
        head = films.remote(films.BRANCH)
        for data in (b'first',b'second'):
            self.assertEqual(self.git('show',head+':v1/'+films.digest(data)+'.mp4'),data)
        self.assertEqual(self.git('write-tree'),self.initial)
        self.assertEqual(self.git('branch','--show-current').strip(),b'main')
        self.assertEqual(self.git('rev-parse','HEAD'),self.git('rev-parse','origin/main'))

    def test_invalid(self):
        with self.assertRaises(ValueError):
            films.inspect_clip(films.ROOT / 'other','beta')
        with self.assertRaises(ValueError):
            films.decide(self.jobs,'Genie release film v1\n'+self.b+'\nrevision 1\nasset notes\ndecision approve')


if __name__ == '__main__':
    unittest.main()
