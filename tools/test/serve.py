"""시험용 사이트 서버: web 폴더를 8791로. (python -m http.server는 대기열이 5라 모듈을 한꺼번에 받을 때 접속을 거절하는 일이 있다)
   python tools/test/serve.py [포트]"""
import http.server, os, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'web'))
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json'}
    def log_message(self, *a): pass
class S(http.server.ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
S(('127.0.0.1', int(sys.argv[1]) if len(sys.argv) > 1 else 8791), H).serve_forever()
