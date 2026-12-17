import json, base64
from unittest import TestCase, IsolatedAsyncioTestCase
import companion
from wire import public
from phone import ENVELOPE, parse_invite, identity, key_info, health, seal, rsa, padding, serialization, hashes, AESGCM

class Phone(TestCase):
    def test_phone_invitation(self):
        code='ABCD EFGH JKLM NPQR STUV'
        pin='cd'*32
        self.assertEqual(parse_invite('GENIE-ASSISTANT '+pin+':'+code),(code.replace(' ',''),pin))
        self.assertEqual(parse_invite(code.lower()),(code.replace(' ',''),''))
        for invalid in [None, 'A'*21, 'GENIE-ASSISTANT oops:'+code, 'https://test.invalid/'+code,'A'*20+';extra', '1'*20]:
            with self.assertRaises(ValueError):parse_invite(invalid)
    def test_distinct_identity(self):
        self.assertNotEqual(identity('code','phone'),identity('code','owner'))
        self.assertNotEqual(identity('code','phone'),identity('new','phone'))
    def test_private_key_required(self):
        dev=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        raw=dev.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
        pub,check=key_info(base64.b64encode(raw))
        self.assertEqual(len(check),8)
        msg=seal(pub,dict(token='synthetic'))
        self.assertNotIn('synthetic',json.dumps(msg))
        key=dev.decrypt(base64.b64decode(msg['key']),padding.OAEP(mgf=padding.MGF1(hashes.SHA1()),algorithm=hashes.SHA256(),label=None))
        clear=AESGCM(key).decrypt(base64.b64decode(msg['iv']),base64.b64decode(msg['body']),ENVELOPE)
        self.assertEqual(json.loads(clear),dict(token='synthetic'))
    def test_telemetry_allowlist(self):
        self.assertEqual(health(dict(state='idle',fault='',assistant=True,transcript='synthetic')),dict(state='idle',fault='',assistant=True))
        with self.assertRaises(ValueError):health(dict(state='idle',fault='private details'))

    def test_independent_link_credentials(self):
        phone,owner=companion.keys()
        self.assertEqual(public(bytes.fromhex(phone['secret'])),owner['phone'])
        self.assertEqual(public(bytes.fromhex(owner['secret'])),phone['owner'])
        self.assertNotIn(phone['secret'],json.dumps(owner))
        self.assertNotEqual(companion.keys()[1],owner)

class Heartbeat(IsolatedAsyncioTestCase):
    async def test_presence_only_and_allowlisted_diagnostics(self):
        class Channel:
            async def send(self,b):self.last=b
            async def read(self):return self.data
        peer=Channel()
        peer.data=b'online'
        self.assertEqual(await companion.heartbeat(peer),{})
        self.assertEqual(peer.last,b'ping')
        peer.data=b'{"state":"idle","assistant":true,"fault":"","text":"private"}'
        self.assertNotIn('text',await companion.heartbeat(peer))
        peer.data=b'{"state":"invalid","fault":""}'
        with self.assertRaises(ValueError):await companion.heartbeat(peer)
