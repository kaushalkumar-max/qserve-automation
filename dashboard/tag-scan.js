// A tag in front of the app's scanner. The web build of the app has no camera part: for the checks of the scan pages the app's own
// question "what does the camera see?" is answered from here, in this browser tab only. Looking the code up, the pages and the
// booking behind it are the app's own work. Both parts of the app (venue and Open Portal) ask in their own place.
const ASKS = [
  /(case 0:)(s=3\nreturn A\.d\(A\.\w+\(\),\$async\$\w+\)\ncase 3:q=b\.b\ns=1\nbreak)/,
  /(case 0:)(p=4\ns=7\nreturn A\.d\(A\.\w+\(\),\$async\$\w+\)\ncase 7:n=b\nm=n\.b\nq=m)/,
];
const ANSWER = '$1if(globalThis.__qTags){q=globalThis.__qTags.length?globalThis.__qTags.shift():"";s=1;break}$2';
let url = null;

async function appWithTags() {
  if (url) return url;
  let t = await (await fetch("/app/main.dart.js")).text();
  for (const re of ASKS) { if (!re.test(t)) throw new Error("the scanner of this app version cannot be played in the browser"); t = t.replace(re, ANSWER); }
  return (url = URL.createObjectURL(new Blob([t], { type: "text/javascript" })));
}

export function tagScanner(frame) {
  // on a tablet the app's own scanner page opens with the real camera; the test part hands it the code (tabletport/TestPart.kt)
  if (frame.remote) { const T = frame.remote; return { async on() {}, off() { if (T.live()) T.camera(); }, show(...codes) { T.show(codes); }, left: () => T.tags }; }
  let before = null;
  return {
    // before the app is opened; the hook goes with the phone of the check (phoneEnv)
    async on() {
      const src = await appWithTags(), boot = frame.__qBoot; before = boot || false;
      frame.__qBoot = (w) => {
        if (boot) boot(w); w.__qTags = [];
        const P = w.HTMLScriptElement.prototype, D = Object.getOwnPropertyDescriptor(P, "src");
        Object.defineProperty(P, "src", { configurable: true, get() { return D.get.call(this); }, set(v) { D.set.call(this, /main\.dart\.js/.test(String(v)) ? src : v); } });
      };
    },
    // the phone of the other tests again (a check of a known bug gives the whole phone back, phoneEnv)
    off() { if (before === null) return; if (before) frame.__qBoot = before; else delete frame.__qBoot; before = null; },
    // the tags the camera will see, one after the other; none = the scanner is closed without a scan
    show(...codes) { frame.contentWindow.__qTags = codes; },
    left: () => (frame.contentWindow.__qTags || []).length,
  };
}
