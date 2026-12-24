import { RefreshControl, ScrollView, View } from "react-native";
import { Text, Card, Badge, Sparkline } from "soma-style";
import { useHevyStatus, usePullRefresh } from "../../lib/api";
import { ServerError } from "../../components/server-error";
import { workoutBadge, workoutLine } from "../../lib/workout-text";

/** The state of the sync, from /api/hevy/status. What the server did not say is left out. */
export default function SyncScreen() {
  const { data, error, refetch } = useHevyStatus();
  const { refreshing, onRefresh } = usePullRefresh(refetch);
  const recent = data?.recent ?? [];
  // recent is newest-first; a sparkline reads oldest→newest.
  const kcalSeries = [...recent].reverse().map((w) => w.calories);

  return (
    <ScrollView
      className="flex-1 bg-base"
      contentContainerClassName="items-center px-5 py-6"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#77c8d1" />}
    >
      <View className="w-full max-w-2xl gap-4">
        <View className="flex-row items-center gap-2">
          <Text variant="title">Sync status</Text>
          {data ? (
            <Badge
              label={data.garminConnected ? "Garmin connected" : "Garmin offline"}
              tone={data.garminConnected ? "success" : "danger"}
            />
          ) : null}
        </View>

        <ServerError error={error} />

        {/* Connection cards */}
        <View className="flex-row gap-3">
          <Card className="flex-1 gap-1">
            <Text variant="eyebrow">Hevy</Text>
            <Text variant="title" className={data?.hevyConnected ? "text-teal" : "text-text-muted"}>
              {data?.hevyConnected ? "Connected" : "—"}
            </Text>
            <Text variant="micro">{data ? `${recent.length} recent workouts` : "Workout source"}</Text>
          </Card>
          <Card className="flex-1 gap-1">
            <Text variant="eyebrow">Garmin</Text>
            <Text variant="title" className={data?.garminConnected ? "text-teal" : "text-text-muted"}>
              {data?.garminConnected ? "Connected" : "—"}
            </Text>
            <Text variant="micro">FIT upload target</Text>
          </Card>
        </View>

        {/* Totals */}
        <Card className="gap-3">
          <Text variant="eyebrow">Synced to Garmin</Text>
          <View className="flex-row items-end gap-2">
            <Text variant="display">{data ? data.totalSynced : error ? "—" : "…"}</Text>
            <Text variant="title" className="text-text-muted">workouts all-time</Text>
          </View>
          {data ? (
            <Text variant="caption" className="text-text-secondary">{data.syncedThisWeek} in the last 7 days</Text>
          ) : null}
        </Card>

        {/* Recent-workout calorie trend */}
        {kcalSeries.length >= 2 ? (
          <Card className="gap-2">
            <View className="flex-row items-center justify-between">
              <Text variant="eyebrow">Workout calories · last {kcalSeries.length}</Text>
              <Text variant="caption" className="tabular-nums text-text-secondary">
                {kcalSeries[kcalSeries.length - 1]} kcal
              </Text>
            </View>
            <Sparkline data={kcalSeries} baseline color="#b17850" />
          </Card>
        ) : null}

        {/* Latest few — full list is on History */}
        <View className="gap-2">
          <Text variant="eyebrow">Latest</Text>
          {recent.slice(0, 3).map((w) => (
            <Card key={w.hevy_id} className="gap-2">
              <View className="flex-row items-center justify-between">
                <View className="flex-1 pr-2">
                  <Text variant="body" className="text-text" numberOfLines={1}>{w.title || "Untitled workout"}</Text>
                  <Text variant="micro">{workoutLine(w)}</Text>
                </View>
                <Badge {...workoutBadge(w.status)} />
              </View>
            </Card>
          ))}
          {data && recent.length === 0 ? (
            <Card><Text variant="body" className="text-text-secondary">No workouts synced yet.</Text></Card>
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}
