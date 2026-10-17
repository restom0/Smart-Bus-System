// Mirrors vn.hcmut.smartbus.prediction.FeatureCatalog: the inputs the prediction service can supply at run time.

export const FEATURES = [
  "route_id",
  "direction",
  "stops_remaining",
  "distance_remaining_m",
  "hour",
  "weekday",
  "minute_of_day",
  "speed_kmh",
] as const;

export const LABEL = "minutes_to_arrival";

/** Columns every evaluation CSV must contain (FR-14); trip_id keeps test trips apart from training trips. */
export const TEST_SET_COLUMNS = ["trip_id", ...FEATURES, LABEL];

export const ALGORITHM_NAMES: Record<string, string> = {
  RandomForestRegressor: "Random Forest Regression",
  LinearRegression: "Linear Regression",
  DecisionTreeRegressor: "Decision Tree Regressor",
  SVR: "SVR",
};

export function algorithmName(algorithm: string): string {
  return ALGORITHM_NAMES[algorithm] ?? algorithm;
}
