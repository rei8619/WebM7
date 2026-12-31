# SPDX-License-Identifier: MIT
"""Pack WebM7 into one HTML file that opens without a web server.

Usage: python3 tools/build_single_html.py OUTPUT.html
"""
import base64, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIME = {'.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml',
        '.md': 'text/plain;charset=utf-8', '.rom': 'application/octet-stream'}


def data_url(data, ext):
    return f'data:{MIME[ext]};base64,' + base64.b64encode(data).decode()


def file_url(rel):
    p = ROOT / rel
    return data_url(p.read_bytes(), p.suffix)


def fix_imports(src):
    return re.sub(r"""(from\s+|^import\s+)(['"])\./(?:core/)?([\w.]+\.js)\2""",
                  r'\1\2m7/\3\2', src, flags=re.M)


html = (ROOT / 'index.html').read_text(encoding='utf-8')
imports = {}
for p in sorted((ROOT / 'core').glob('*.js')):
    src = fix_imports(p.read_text(encoding='utf-8'))
    src = src.replace("new URL('./audio-worklet-processor.js', import.meta.url)",
                      'globalThis.M7_WORKLET_URL')
    imports['m7/' + p.name] = data_url(src.encode(), '.js')

files = {str(p.relative_to(ROOT).as_posix()): file_url(p.relative_to(ROOT))
         for pat in ('assets/altroms/*.rom', '*.md', 'docs/*.md') for p in ROOT.glob(pat)}
notices = '\n\n'.join(
    f'===== {n} =====\n' + (ROOT / n).read_bytes().decode('cp932' if 'fmgen_readme' in n else 'utf-8')
    for n in ('LICENSE', 'LICENSE-fmgen.md', 'core/fmgen_readme.txt', 'assets/altroms/LICENSE',
              'assets/altroms/LICENSE-MIT.md', 'assets/altroms/LICENSE-FONT.md'))

head = ('<script type="text/plain" id="licenses">\n' + notices.replace('</script', '<\\/script') + '\n</script>\n'
        + '<script type="importmap">' + json.dumps({'imports': imports}) + '</script>\n'
        + '<script>globalThis.M7_WORKLET_URL=' + json.dumps(file_url('core/audio-worklet-processor.js'))
        + ';(()=>{const F=' + json.dumps(files) + ',f=globalThis.fetch;'
        'globalThis.fetch=(u,o)=>{const k=String(u).split("?")[0].replace(/^\\.\\//,"");'
        'return f.call(globalThis,F[k]||u,o);};})();</script>\n')


def css(m):
    text = (ROOT / m[1]).read_text(encoding='utf-8')
    text = re.sub(r"url\('\.\./([^']+)'\)", lambda u: f"url('{file_url(u[1])}')", text)
    return '<style>\n' + text + '\n</style>'


html = re.sub(r'<link rel="manifest"[^>]*>\n', '', html)
html = re.sub(r'<link rel="stylesheet" href="([^"]+)">', css, html)
html = re.sub(r'(<(?:link|img)[^>]*?(?:href|src)=")((?:icons|docs/images)/[\w./-]+)"',
              lambda m: m[1] + file_url(m[2]) + '"', html)
html = html.replace('<script type="module" src="core/softkbd.js"></script>',
                    '<script type="module">import "m7/softkbd.js";</script>')
html = fix_imports(html)
html = re.sub(r'(<head[^>]*>\n?)', lambda m: m[1] + '<meta charset="utf-8">\n' + head, html, count=1)
out = pathlib.Path(sys.argv[1])
out.write_text(html, encoding='utf-8')
print(out, out.stat().st_size)
