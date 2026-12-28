// The one stylesheet every page carries. Its look is described in the CodeOni Specification.
export const STYLE = `:root{--bg:#14121E;--surface:#211E2E;--surface-2:#2C2839;--line:#423B52;--text:#F8F3ED;--muted:#C7BFCD;--prose:#DDD6DC;--edge:#706787;
  --accent:#FF8B24;--accent-text:#FF8B24;--on-accent:#14121E;--danger:#FF6B6B;--on-danger:#14121E;
  --font:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:ui-monospace,"Cascadia Code",Consolas,monospace;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#FAF5EF;--surface:#FFFFFF;--surface-2:#F0E8DE;--line:#D8CDC4;--text:#241E2B;--muted:#51495A;
  --prose:#241E2B;--edge:#241E2B;--accent-text:#87420D;--danger:#B3261E;--on-danger:#FFFFFF;color-scheme:light}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0 auto;max-width:var(--page);padding:24px 16px 32px;background:var(--bg);color:var(--text);font:400 1.0625rem/1.55 var(--font)}

/* widths, in the steps codeoni.com uses: a form stays a phone's width, reading text a little wider, and the account
   page takes the site's page width, which grows from 2000 and 3000 pixels as the text grows with it */
:root{--page:30rem}
.reading{--page:45rem}
.wide{--page:1180px}
@media (min-width:861px){body{padding:40px 24px 48px}.wide .panel{padding:36px}}
@media (min-width:2000px){:root{font-size:112.5%}.wide{--page:1560px}}
@media (min-width:3000px){:root{font-size:125%}.wide{--page:1880px}}
h1,h2,p,dl,dd,form{margin:0}
h1{font-size:1.6rem;font-weight:800;line-height:1.1;letter-spacing:-.02em;overflow-wrap:anywhere}
h2{font-size:1.15rem;font-weight:700}
.reading h2{margin-top:8px}
p{color:var(--prose);overflow-wrap:anywhere}
a{color:var(--accent-text);text-decoration-thickness:1px;text-underline-offset:.18em}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid var(--accent-text);outline-offset:2px;border-radius:2px}

/* frame */
.top{margin-bottom:22px}
.word{display:inline-block;padding-block:2px;color:var(--text);text-decoration:none;font-size:1.35rem;font-weight:800;line-height:1;letter-spacing:-.03em}
.word .oni{color:var(--accent)}
.word .sub{font-weight:500;color:var(--muted)}
.panel{display:grid;gap:16px;padding:28px;background:var(--surface);border:2px solid var(--text);border-radius:14px;box-shadow:6px 6px 0 var(--accent)}
.bottom{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px 24px;margin-top:24px;font-size:.92rem}
.bottom nav{display:flex;flex-wrap:wrap;gap:8px 16px}
.bottom a{color:var(--muted)}
/* small links keep a target of at least 24px */
.bottom a,.aside,.back,.actions a:not(.btn){display:inline-block;padding-block:2px}

/* forms */
form{display:grid;gap:12px}
label{display:grid;gap:6px;font-weight:600;font-size:.92rem}
input{font:400 1rem/1.4 var(--font);padding:12px 14px;width:100%;min-width:0;border:2px solid var(--edge);border-radius:10px;background:var(--surface);color:var(--text)}
input:focus-visible{border-color:var(--text);outline-offset:2px}
input:user-invalid,input[aria-invalid="true"]{border-color:var(--danger)}

/* buttons: a plain button is the primary one */
button,.btn{justify-self:start;display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:14px 20px;
  font:600 1rem/1 var(--font);text-decoration:none;cursor:pointer;border:2px solid var(--text);border-radius:10px;
  background:var(--accent);color:var(--on-accent);box-shadow:4px 4px 0 var(--text)}
.ghost{background:transparent;color:var(--text);box-shadow:none}
.ghost:hover{background:var(--surface-2)}
.danger{background:transparent;color:var(--danger);border-color:var(--danger);box-shadow:none}
.danger:hover,.danger:focus-visible{background:var(--danger);color:var(--on-danger)}
@media (prefers-reduced-motion:no-preference){
  button,.btn{transition:transform .12s,box-shadow .12s,background-color .12s}
  button:not(.ghost):not(.danger):hover,.btn:not(.ghost):not(.danger):hover{transform:translate(-2px,-2px);box-shadow:6px 6px 0 var(--text)}
  button:not(.ghost):not(.danger):active,.btn:not(.ghost):not(.danger):active{transform:translate(2px,2px);box-shadow:2px 2px 0 var(--text)}}
.actions{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center}
.actions form{display:contents}

.or{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:.92rem}
.or::before,.or::after{content:"";flex:1;border-top:1px solid var(--line)}

/* text */
.hint{color:var(--muted);font-size:.92rem}
.notice{padding:12px 14px;border-radius:10px;background:var(--surface-2);color:var(--text);font-size:.92rem}
.problem{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-left:4px solid var(--danger);border-radius:10px;
  background:color-mix(in srgb,var(--danger) 12%,var(--surface));color:var(--text);font-weight:600}
.problem::before{content:"!";content:"!" / "";flex:none;display:grid;place-items:center;width:1.4em;height:1.4em;border-radius:50%;
  background:var(--danger);color:var(--on-danger);font-weight:800;line-height:1}
.address{display:block;overflow-wrap:break-word}
.back{color:var(--muted);text-decoration:none;font-size:.92rem}
.back::before{content:"<-\\00a0";content:"<-\\00a0" / "";white-space:nowrap}
.back:hover{color:var(--text)}

/* account */
.head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px}
.head button,.head .btn{min-height:2.5rem;padding:10px 16px}
.aside{font-size:.86rem}
.rows div{display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:3.25rem;padding-block:8px;border-bottom:1px solid var(--line)}
.rows dt{flex:none;color:var(--muted);font-size:.92rem}
.rows dd{display:flex;justify-content:flex-end;align-items:center;gap:10px;min-width:0;font-weight:600;text-align:right;overflow-wrap:anywhere}
.rows dd span{min-width:0}
.rows dd a{flex:none;font-weight:400}
.edit{display:grid;place-items:center;width:2.25rem;height:2.25rem;color:var(--text);border:2px solid var(--edge);border-radius:8px}
.edit:hover{background:var(--surface-2);border-color:var(--text)}
.edit svg{width:1.1rem;height:1.1rem}
.zone{display:grid;gap:12px;margin-top:8px;padding-top:24px;border-top:2px solid var(--line)}
.danger-zone{border-top-color:var(--danger)}

/* account tabs: plain links, the current one marked by weight and a bar, not by colour alone */
.tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:2px solid var(--line)}
.tabs a{margin-bottom:-2px;padding:12px 16px;color:var(--muted);font-weight:600;text-decoration:none;border-bottom:4px solid transparent;border-radius:8px 8px 0 0}
.tabs a:hover{color:var(--text);background:var(--surface-2)}
.tabs a[aria-current]{color:var(--text);font-weight:800;border-bottom-color:var(--accent)}

/* account dashboard: one column on a phone; from 861 two columns, the details and the delete zone at the side and
   the games beside them, and on the Bingo tab the two records side by side */
.overview,.sides{display:grid;gap:24px;align-items:start}
.details,.games{display:grid;gap:16px;align-content:start}
.overview .zone{margin-top:0}
.zone form{max-width:30rem}
.card{display:grid;gap:14px;align-content:start;min-width:0;container-type:inline-size;padding:20px;background:var(--bg);border:2px solid var(--line);border-radius:12px}
.line a{color:var(--text);font-size:1.15rem;font-weight:700;text-decoration:none}
.line a::after{content:"\\00a0->";content:"\\00a0->" / "";white-space:nowrap;color:var(--accent-text)}
.line a:hover{text-decoration:underline}
.verdict{color:var(--text);font-size:1.45rem;font-weight:800;line-height:1.15;letter-spacing:-.01em}
.bar{display:flex;height:18px;background:var(--surface);border:2px solid var(--text);border-radius:999px;overflow:hidden}
.bar span{flex-basis:0}
.bar span+span{border-left:2px solid var(--text)}
.won{background:var(--accent)}
.drawn{background:repeating-linear-gradient(135deg,var(--text) 0 2px,transparent 2px 6px)}
.lost{background:var(--surface)}
.key{display:flex;flex-wrap:wrap;gap:6px 20px;margin:0;padding:0;list-style:none;color:var(--muted);font-size:.92rem}
.key li{display:flex;align-items:center;gap:8px}
.key span{flex:none;width:16px;height:16px;border:2px solid var(--text);border-radius:4px}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tiles div:last-child:nth-child(odd){grid-column:1 / -1}
@container (min-width:26rem){.tiles{grid-template-columns:repeat(3,minmax(0,1fr))}.tiles div:last-child:nth-child(odd){grid-column:auto}
  .games .tiles{grid-template-columns:repeat(auto-fit,minmax(7rem,1fr))}}
.tiles div{display:grid;gap:6px;align-content:space-between;padding:12px 14px;background:var(--surface-2);border-radius:10px}
.tiles dt{color:var(--muted);font-size:.86rem;line-height:1.3}
.tiles dd{font-size:1.6rem;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.abandoned,.abandoned .tiles{grid-template-columns:minmax(0,1fr)}
@media (min-width:861px){
  .overview{grid-template-columns:minmax(16rem,21rem) minmax(0,1fr);grid-template-rows:auto 1fr;gap:32px 40px}
  .games{grid-column:2;grid-row:1 / span 2}
  .overview .zone{grid-column:1}
  .sides{grid-template-columns:repeat(2,minmax(0,1fr))}
  .card{padding:24px}
  .verdict{font-size:1.7rem}
  .abandoned{grid-template-columns:minmax(9rem,12rem) minmax(0,1fr);align-items:center;column-gap:24px}}

/* touch screens: targets of at least 44px, without moving what is around them more than needed */
@media (pointer:coarse){
  .word,.bottom a,.aside,.back,.rows dd a:not(.edit),.actions a:not(.btn){padding-block:12px}
  .word{margin-block:-10px}
  .back{margin-block:-10px}
  .line{margin-block:-9px}
  .line a{display:inline-block;padding-block:9px}
  .head button,.head .btn{min-height:44px}
  .edit{position:relative}
  .edit::after{content:"";position:absolute;inset:-6px}}

/* development only: never mistaken for a real way in */
.dev{margin-top:8px;padding:16px;border:2px dashed var(--edge);border-radius:10px;color:var(--muted)}
.dev::before{content:"Development only";font:600 .72rem/1.3 var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--danger)}

@media (max-width:420px){.panel,.card{padding:20px 16px;}.panel{box-shadow:4px 4px 0 var(--accent)}h1{font-size:1.4rem}button,.btn{width:100%}.head button,.head .btn{width:auto}.actions form{display:block;width:100%}
  .bottom{display:grid;grid-template-columns:1fr 1fr;justify-items:start;gap:4px 16px}.bottom nav{display:contents}}`;
