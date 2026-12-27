import { useRef, useState, type ComponentRef } from "react";
import { Linking, View, type TextInput } from "react-native";
import { signIn, useServer } from "../lib/server";
import { Button, Field } from "../look/controls";
import { usePalette } from "../look/palette";
import { CableCar } from "../look/pictures";
import { EDGE, Part, Scene } from "../look/scene";
import { Words } from "../look/words";

const HOW = "https://github.com/drkostas/hevy2garmin#vercel-deploy-no-coding-required";

/** Which hevy2garmin the app shows, and the password of it. The website's own sign-in page, with an address. */
export default function ConnectScreen() {
  const { base } = useServer();
  const palette = usePalette();
  const [address, setAddress] = useState(base ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const second = useRef<ComponentRef<typeof TextInput>>(null);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    // After a success this page is gone.
    const wrong = await signIn(address, password);
    if (!wrong) return;
    setError(wrong);
    setBusy(false);
  };

  return (
    <Scene title="hevy2garmin" under="Your workouts travel from Hevy to Garmin." picture={<CableCar hevy garmin />}>
      <View style={{ paddingHorizontal: EDGE, paddingTop: 28, gap: 18 }}>
        <Field
          label="The address of your hevy2garmin"
          value={address}
          onChangeText={setAddress}
          placeholder="my-hevy2garmin.vercel.app"
          keyboardType="url"
          textContentType="URL"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => second.current?.focus()}
        />
        <Field
          ref={second}
          label="Your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void send()}
        />
        {error ? (
          <Words strong color={palette.alarm} accessibilityRole="alert">
            {error}
          </Words>
        ) : null}
        <Button label={busy ? "Signing in" : "Sign in"} disabled={busy || !address.trim()} onPress={() => void send()} />
      </View>
      <Part title="No hevy2garmin yet?" under="This app shows a website of your own, which you set up once. Then you sign in here with its address and the password that you chose for it.">
        <Button quiet link label="See how to set it up" onPress={() => void Linking.openURL(HOW)} />
      </Part>
    </Scene>
  );
}
