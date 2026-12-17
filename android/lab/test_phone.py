import json, base64
from unittest import TestCase
from phone import ALPN, identity, key_info, health, seal, rsa, padding, serialization, hashes, AESGCM

class Phone(TestCase):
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
        clear=AESGCM(key).decrypt(base64.b64decode(msg['iv']),base64.b64decode(msg['body']),ALPN)
        self.assertEqual(json.loads(clear),dict(token='synthetic'))
    def test_telemetry_allowlist(self):
        self.assertEqual(health(dict(state='idle',fault='',assistant=True,transcript='synthetic')),dict(state='idle',fault='',assistant=True))
        with self.assertRaises(ValueError):health(dict(state='idle',fault='private details'))
