/* Timers and animation frames that keep working when the tab is in the background (web test build and simulator page).
   Chrome pauses requestAnimationFrame and slows setTimeout in hidden tabs; while the tab is hidden these run on a worker's
   clock instead, and pending ones are moved over the moment it is hidden (and back when it is shown).
   A tab can also count as visible while Chrome hardly draws it (covered window, busy computer): ten times a second a
   watchdog looks for frames and timers that are more than 0.2 s late, runs them, and uses the worker's clock for 5 s.
   The app itself is told the page is always visible: Flutter stops drawing altogether when it hears that its page is hidden
   (another tab or window in front), and a test would then look at an empty screen until the tab comes back. */
(function(){if(window.__qTimers)return;window.__qTimers=1;
var D=document,HD=typeof Document!=="undefined"&&Object.getOwnPropertyDescriptor(Document.prototype,"hidden"),sT=window.setTimeout,cT=window.clearTimeout,rA=window.requestAnimationFrame,cA=window.cancelAnimationFrame,W=null,n=1,T={},slow=0;
function now(){return performance.now()}
function hid(){try{return HD&&HD.get?!!HD.get.call(D):!!D.hidden}catch(e){return false}}
if(HD&&HD.get)try{Object.defineProperty(D,"hidden",{configurable:true,get:function(){return false}});Object.defineProperty(D,"visibilityState",{configurable:true,get:function(){return"visible"}})}catch(e){}
function wk(){if(W===null){try{var s="var t={};setInterval(function(){postMessage(0)},100);onmessage=function(e){var d=e.data;if(d[0]){t[d[1]]=setTimeout(function(){delete t[d[1]];postMessage(d[1])},d[2])}else{clearTimeout(t[d[1]]);delete t[d[1]]}}";W=new Worker(URL.createObjectURL(new Blob([s],{type:"text/javascript"})));W.onmessage=function(e){if(e.data)fire(e.data);else sweep()}}catch(e){W=false}}return W}
function fire(id){var t=T[id];if(!t)return;delete T[id];if(t.raf)t.f(now());else t.f()}
function sweep(){var t0=now();for(var k in T){var id=+k,t=T[id];if(!t||t.wk||t0-t.due<200)continue;slow=t0+5000;window.__qLate=(window.__qLate||0)+1;drop(id,t);try{fire(id)}catch(x){(function(x){sT.call(window,function(){throw x},0)})(x)}}}
function arm(id){var t=T[id];if(!t)return;var ms=Math.max(0,t.due-now());if((hid()||now()<slow)&&wk()){t.wk=1;W.postMessage([1,id,t.raf?16:ms])}else{t.wk=0;t.nat=t.raf?rA.call(window,function(ts){if(T[id]===t){delete T[id];t.f(ts)}}):sT.call(window,function(){if(T[id]===t)fire(id)},ms)}}
function drop(id,t){if(t.wk){if(W)W.postMessage([0,id])}else if(t.raf)cA.call(window,t.nat);else cT.call(window,t.nat)}
function add(f,ms,raf){var id=n++;T[id]={f:f,due:now()+(+ms||0),raf:raf};arm(id);return id}
function del(id){var t=T[id];if(!t)return;delete T[id];drop(id,t)}
window.setTimeout=function(f,ms){var a=[].slice.call(arguments,2);if(typeof f!=="function"){var c=String(f);f=function(){(0,eval)(c)}}return add(function(){f.apply(window,a)},ms,0)};
window.clearTimeout=window.clearInterval=function(id){del(+id)};
window.setInterval=function(f,ms){var a=[].slice.call(arguments,2),id=n++;ms=Math.max(4,+ms||0);function go(){T[id]={f:function(){go();f.apply(window,a)},due:now()+ms,raf:0};arm(id)}go();return id};
window.requestAnimationFrame=function(f){return add(f,0,1)};window.cancelAnimationFrame=function(id){del(+id)};
D.addEventListener("visibilitychange",function(){for(var k in T){var id=+k,t=T[id];if(hid()?!t.wk:t.wk){drop(id,t);arm(id)}}});
wk();
})();
