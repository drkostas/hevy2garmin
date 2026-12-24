import { IntentLink } from "@/components/intent-link";
import { Scene } from "@/components/look/scene";

export default function NotFound() {
  return (
    <Scene title="Nothing is here" under="This page does not exist, or the workout was deleted in Hevy.">
      <div className="edge pt-10">
        <IntentLink href="/dashboard" className="btn">
          Go to the start page
        </IntentLink>
      </div>
    </Scene>
  );
}
