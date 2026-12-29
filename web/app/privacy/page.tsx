import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { IntentLink } from "@/components/intent-link";
import { CableCar } from "@/components/look/pictures";
import { Part, Scene } from "@/components/look/scene";
import { demoMode } from "@/lib/demo";
import { noticeBy, tryApp } from "@/lib/try-out";

export const metadata: Metadata = {
  title: "What this site reads and keeps",
  description: "The privacy notice of the hevy2garmin demo site",
};

/**
 * The privacy notice of the demo site (#910). Every line of it was checked against the code: the
 * sign-ins in lib/try-out.ts, what is read in lib/try-workouts.ts and lib/try-plan.ts, the sign-in helper in garmin-auth's
 * worker, and the visit counter in lib/visit-counter.ts. Whoever changes one of them changes this page.
 */
const KEPT: ReadonlyArray<{ what: string; where: string; long: string }> = [
  { what: "Your sign-ins to Hevy and Garmin", where: "In your own browser, in sealed cookies that only this site can open", long: "One hour at most" },
  { what: "Your last five workouts", where: "Read from Hevy and shown to you", long: "Not kept" },
  { what: "Your workouts of six months and your gym plan, when you ask for a plan", where: "Read from Hevy, and then only in the page that you have open", long: "Until you close the page" },
  { what: "Your Garmin password", where: "Through this site and its sign-in helper to Garmin, once", long: "Not kept" },
  { what: "Your Garmin email address", where: "At the sign-in helper, only while Garmin waits for a code from you", long: "10 minutes" },
  { what: "The workout you send", where: "In your Garmin account", long: "Until you delete it there" },
  { what: "Your visit", where: "On a server of this project, with the day, your IP address, the name of your browser and the page you came from", long: "The IP address 30 days, and up to 14 more in encrypted backups" },
];

const Out = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="link text-on">
    {children}
  </a>
);

export default async function PrivacyPage() {
  if (!demoMode()) await connection();
  const by = noticeBy();
  if (!tryApp() || !by) notFound();
  return (
    <Scene
      title="What this site reads and keeps"
      under="No workout, no password and no key of yours stays here."
      action={
        <IntentLink href="/try" className="btn">
          Back to the try-out
        </IntentLink>
      }
      picture={<CableCar hevy garmin />}
    >
      <section className="edge pt-10">
        <div role="table" aria-label="What is kept, where and how long" className="rows max-w-[1080px]">
          <div role="row" className="grid grid-cols-[1fr_1.7fr_0.8fr] gap-8 pb-3 text-soft max-md:sr-only">
            <span role="columnheader">What</span>
            <span role="columnheader">Where</span>
            <span role="columnheader">How long</span>
          </div>
          {KEPT.map((k) => (
            <div role="row" key={k.what} className="grid gap-x-8 gap-y-1 py-4 md:grid-cols-[1fr_1.7fr_0.8fr]">
              <span role="cell" className="font-[650]">{k.what}</span>
              <span role="cell">{k.where}</span>
              <span role="cell" className="max-md:text-soft">{k.long}</span>
            </div>
          ))}
        </div>
      </section>

      <Part title="From Hevy">
        <div className="max-w-[66ch] space-y-4 text-soft">
          <p>Hevy asks you first, and you can say no. The permission is to read your workouts, so this site cannot change anything in Hevy. It gets your user name and your user ID with it. Hevy also offers your profile picture, and this site does not use it.</p>
          <p>Each time you open the page it asks Hevy for your last five workouts, with their names, times, exercises, sets and notes. You see them, and the server forgets them with that answer.</p>
          <p>When you ask for a gym plan, it reads your workouts of the last six months. It uses their times, exercises, sets, weights and repetitions, and never their names or notes. The page in your browser holds them in a sealed form together with the plan and sends them back with your next press, because the server keeps neither. A program makes the plan by fixed rules. No AI model reads your workouts or learns from them.</p>
        </div>
      </Part>

      <Part title="To Garmin">
        <div className="max-w-[66ch] space-y-4 text-soft">
          <p>
            Garmin has no sign-in for a site like this one, so you type your Garmin email and password here. They go once to{" "}
            <Out href="https://github.com/drkostas/garmin-auth/blob/main/worker/index.js">a small sign-in helper at Cloudflare</Out>, which signs in at Garmin and gives back a key. Nothing stores or logs the password. When Garmin wants a code from you, the helper keeps your email address and that half-finished sign-in for up to 10 minutes. When Garmin says that there were too many tries, it keeps a scrambled form of the address for 2 hours.
          </p>
          <p>When you press the button, one workout goes to your Garmin account with its name, times, exercises, sets, weights and an estimate of the calories. Your notes in Hevy do not go. Nothing goes before that.</p>
        </div>
      </Part>

      <Part title="Visits">
        <p className="max-w-[66ch] text-soft">This site counts its visits to learn how many people come and how many programs. After 30 days the IP address is deleted and only that answer stays. Visits from before 12 December 2026 have no address any more, and the last backup that still holds them is deleted on 10 January 2027. Its cookies are the ones of the two sign-ins, and there are none for advertising. When a page breaks in your browser, the text of the error and the name of your browser are kept too, without your address.</p>
      </Part>

      <Part title="Who else sees it">
        <p className="max-w-[66ch] text-soft">
          <Out href="https://vercel.com/legal/privacy-policy">Vercel</Out> runs this site and <Out href="https://www.cloudflare.com/privacypolicy/">Cloudflare</Out> runs the sign-in helper, both also on computers in the United States. Like every host they see the IP address that you connect from. Hevy and <Out href="https://www.garmin.com/privacy/connect/">Garmin</Out> have your data already and follow their own notices. Nobody else gets anything, and nothing is sold.
        </p>
      </Part>

      <Part title="Your rights">
        <div className="max-w-[66ch] space-y-4 pb-14 text-soft">
          <p>This site works with your workouts because you ask it to, when you sign in and press a button. It counts visits because the project needs to know if anybody uses it. It is for people of 16 years and older.</p>
          <p>
            You can end the sign-ins on <IntentLink href="/try" className="link text-on">the page itself</IntentLink>, take the permission back in Hevy (in your profile settings, under Apps and AI plugins) and delete the workout in Garmin Connect. You can also ask what is kept about you, have it corrected or deleted, or object to it. And you may complain to the data protection authority of your country.
          </p>
          <p>
            {by.name} makes hevy2garmin and answers for this page. Write to{" "}
            <Out href={by.contact.includes("@") ? `mailto:${by.contact}` : by.contact}>{by.contact.replace(/^https:\/\//, "")}</Out>.
          </p>
          <p>Written on 25 December 2026 and changed on 29 December 2026. Earlier versions stand in the history of the project on GitHub.</p>
        </div>
      </Part>
    </Scene>
  );
}
