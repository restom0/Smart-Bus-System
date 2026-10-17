package vn.hcmut.smartbus.evaluation;

/** MAE and RMSE in minutes, and R², on one set of predictions. */
public record RegressionMetrics(double mae, double rmse, double r2) {

    public static RegressionMetrics of(double[] actual, double[] predicted) {
        if (actual.length != predicted.length || actual.length == 0) {
            throw new IllegalArgumentException("actual and predicted must be non-empty and the same length");
        }
        double mean = 0;
        for (double value : actual) {
            mean += value;
        }
        mean /= actual.length;
        double absolute = 0;
        double squared = 0;
        double total = 0;
        for (int i = 0; i < actual.length; i++) {
            double error = predicted[i] - actual[i];
            absolute += Math.abs(error);
            squared += error * error;
            total += (actual[i] - mean) * (actual[i] - mean);
        }
        double r2 = total == 0 ? Double.NaN : 1 - squared / total;
        return new RegressionMetrics(absolute / actual.length, Math.sqrt(squared / actual.length), r2);
    }
}
