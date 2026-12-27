import { Part } from "@/components/look/scene";

/** The signs that Chrome and Safari show, so a step can be found by its picture. */
function Sign({ d, dots = false }: { d: string; dots?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-7 w-7 flex-none" fill={dots ? "currentColor" : "none"} stroke={dots ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
const MENU = <Sign dots d="M12 3.4a2 2 0 100 4 2 2 0 000-4zm0 6.6a2 2 0 100 4 2 2 0 000-4zm0 6.6a2 2 0 100 4 2 2 0 000-4z" />;
const SHARE = <Sign d="M12 15V3m-4 4l4-4 4 4M8 10H5.500v11h13V10H16" />;
const ADD = <Sign d="M4 4h16v16H4zM12 8.500v7M8.500 12h7" />;

const PHONES = [
  { name: "Android, in Chrome", steps: [{ sign: MENU, text: "Open this website and touch the menu with the three dots." }, { sign: ADD, text: "Touch Add to Home screen, then Install. In some versions of Chrome the menu itself says Install." }] },
  { name: "iPhone, in Safari", steps: [{ sign: SHARE, text: "Open this website, touch the button with the three dots, then Share. On an older iPhone, Share is in the bar itself." }, { sign: ADD, text: "Touch More in the lower row, then Add to Home Screen, then Add. On an older iPhone you find it further down in the list." }] },
];

/** How somebody puts this website on the home screen. Where it was opened from there, nobody needs it. */
export function OnYourPhone() {
  return (
    <div className="in-browser">
      <Part title="On your phone" under="Put this website on the home screen of your phone. It then opens like an app, and every button works. It can ask you to sign in one more time.">
        <div className="grid max-w-[1100px] gap-x-14 gap-y-8 md:grid-cols-2">
          {PHONES.map(({ name, steps }) => (
            <section key={name} aria-label={name}>
              <h3 className="text-[18px]">{name}</h3>
              <ol className="rows mt-2 border-y-[1.5px] border-line">
                {steps.map(({ sign, text }) => (
                  <li key={text} className="flex items-center gap-4 py-3.5">
                    {sign}
                    <span>{text}</span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      </Part>
    </div>
  );
}
