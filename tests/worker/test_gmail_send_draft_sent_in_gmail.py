import importlib.util,sys,unittest
from pathlib import Path
folder=Path(__file__).resolve().parents[2]/'python-worker';sys.path.insert(0,str(folder))
spec=importlib.util.spec_from_file_location('send_sent_in_gmail',folder/'gmail_send_worker.py');worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)

class HttpError(Exception):
    def __init__(self,status):super().__init__('HTTP '+str(status));self.resp=type('R',(),{'status':status})()

class Result:
    def __init__(self,v):self.v=v
    def execute(self,**kw):
        assert kw.get('num_retries')==0
        if isinstance(self.v,Exception):raise self.v
        return self.v

def meta(mid,to='zoe@business.test',sender='sender@business.test',subject='Application',labels=('SENT',),date=2_000_000_000_000):
    return {'id':mid,'threadId':'t-'+mid,'labelIds':list(labels),'internalDate':str(date),'payload':{'headers':[{'name':'To','value':to},{'name':'From','value':sender},{'name':'Subject','value':subject}]}}

class Messages:
    def __init__(self,s):self.s=s
    def get(self,**kw):
        self.s.calls.append(('get',kw['id']));assert kw.get('format')=='metadata'
        return Result(self.s.store.get(kw['id'],HttpError(404)))
    def list(self,**kw):self.s.calls.append(('list',kw['q']));assert kw.get('maxResults')==5;return Result({'messages':[{'id':k} for k in self.s.listed]})
    def send(self,**kw):raise AssertionError('must never send')

class Drafts:
    def __init__(self,s):self.s=s
    def get(self,**kw):return Result(self.s.draft_error)
    def send(self,**kw):raise AssertionError('must never send')

class Service:
    def __init__(self,store=None,listed=()):self.store=store or {};self.listed=list(listed);self.calls=[];self.draft_error=HttpError(404)
    def users(self):return self
    def getProfile(self,**kw):return Result({'emailAddress':'sender@business.test'})
    def drafts(self):return Drafts(self)
    def messages(self):return Messages(self)

class Tests(unittest.TestCase):
    env={'ENABLE_GMAIL':'true','ENABLE_GMAIL_SENDING':'true','GMAIL_FROM_ADDRESS':'sender@business.test'}
    def svc(self,store=None,listed=()):return Service(store,listed)
    def run_with(self,s,**kw):
        req={'action':'prepare','mode':'draft','expectedAddress':'sender@business.test','recipient':'zoe@business.test','draftId':'draft-1','draftMessageId':'m1','draftSubject':'Application','draftCreatedAt':1_900_000_000_000,**kw}
        return worker.process_send(req,lambda:s,self.env)

    def test_draft_sent_from_gmail_keeps_its_message_id(self):
        s=self.svc({'m1':meta('m1')})
        r=self.run_with(s)
        self.assertEqual(r['error'],'DRAFT_SENT_IN_GMAIL');self.assertTrue(r['sentInGmail']);self.assertFalse(r['sendingAttempted'])
        self.assertEqual((r['messageId'],r['threadId'],r['sendingAccount']),('m1','t-m1','sender@business.test'))
        self.assertEqual(s.calls,[('get','m1')])

    def test_new_message_id_is_found_in_sent_by_recipient_subject_and_time(self):
        s=self.svc({'old':meta('old',date=1_800_000_000_000),'other':meta('other',subject='Something else'),'m9':meta('m9',subject='Re: Application')},listed=['old','other','m9'])
        r=self.run_with(s)
        self.assertEqual((r['error'],r['messageId']),('DRAFT_SENT_IN_GMAIL','m9'))
        self.assertIn(('list','in:sent to:zoe@business.test after:1899999940'),s.calls)

    def test_still_a_draft_or_other_recipient_is_not_counted_as_sent(self):
        s=self.svc({'m1':meta('m1',labels=('DRAFT',)),'x':meta('x',to='other@business.test')},listed=['x'])
        self.assertEqual(self.run_with(s)['error'],'DRAFT_NOT_FOUND')

    def test_deleted_draft_with_no_sent_copy_says_not_found(self):
        r=self.run_with(self.svc())
        self.assertEqual(r['error'],'DRAFT_NOT_FOUND');self.assertFalse(r['sendingAttempted'])

    def test_other_gmail_errors_stay_preflight_failures(self):
        s=self.svc();s.draft_error=HttpError(500)
        self.assertEqual(self.run_with(s)['error'],'SEND_PREFLIGHT_FAILED');self.assertEqual(s.calls,[])

if __name__=='__main__':unittest.main()
