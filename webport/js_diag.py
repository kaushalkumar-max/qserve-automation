"""Post-build: make the compiled null-check error remember where it was created (JS stack), for the web log.
Only the compiled output changes; the app's code does not."""
import re, sys
p = sys.argv[1]
js = open(p).read()
m = re.search(r'A\.(\w+)\.prototype=\{\nj\(a\)\{return"Null check operator used on a null value"\}\}', js)
if not m:
    print("js_diag: null-check class not found"); sys.exit(0)
n = m.group(1)
js = js.replace(m.group(0), 'A.%s.prototype={\nj(a){return"Null check operator used on a null value"+(this.$stk?" @@ "+this.$stk:"")}}' % n, 1)
c = re.search(r'\b%s:function %s\(\)\{\}' % (n, n), js)
if c:
    js = js.replace(c.group(0), '%s:function %s(){try{this.$stk=String(new Error().stack).split("\\n").slice(2,14).join(" | ")}catch(e){}}' % (n, n), 1)
    print("js_diag: null-check errors carry their stack")
else:
    print("js_diag: constructor not found")
open(p, "w").write(js)
