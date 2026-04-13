# server.py — 一键启动本地 HTTP 服务
# 用法：python server.py
# 说明：import map 需要  http:// 协议，不能直接双击 file:// 打开 index.html

import http.server
import socketserver
import webbrowser
import threading
import os

PORT = 8080
DIR  = os.path.dirname(os.path.abspath(__file__))

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIR, **kwargs)

    def log_message(self, fmt, *args):
        # 简化日志：只显示非 200 请求
        if args[1] != '200':
            super().log_message(fmt, *args)

def open_browser():
    webbrowser.open(f'http://localhost:{PORT}')

with socketserver.TCPServer(('', PORT), Handler) as httpd:
    print(f'✅ 三体模拟服务已启动：http://localhost:{PORT}')
    print('   按 Ctrl+C 停止服务')
    threading.Timer(0.5, open_browser).start()
    httpd.serve_forever()
