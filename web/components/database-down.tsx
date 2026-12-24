import { Scene } from "@/components/look/scene";

/**
 * A page in place of its data when the database does not answer. Rendering the page with empty
 * data instead would show an account with nothing in it, and that reads as lost data (#765).
 */
export function DatabaseDownPage({ title }: { title: string }) {
  return (
    <Scene title={title} under="This page cannot show your data right now.">
      <div role="alert" className="edge max-w-[80ch] pt-10">
        <p className="part">The database is not answering</p>
        <p className="mt-2 text-soft">
          Your data is not shown because nobody could read it. An empty page would look as if it were
          lost. Try again in a few minutes.
        </p>
      </div>
    </Scene>
  );
}
