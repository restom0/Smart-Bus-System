import numpy as np

from smartbus_ml.labels import arrival_times


def test_arrival_is_interpolated_between_fixes():
    ts = np.array([0.0, 60.0, 120.0])
    along = np.array([0.0, 400.0, 800.0])
    stops = np.array([215.0, 615.0, 2000.0])
    arrivals = arrival_times(ts, along, stops, tolerance_m=15)
    assert arrivals[0] == 30.0
    assert arrivals[1] == 90.0
    assert np.isnan(arrivals[2])  # never reached: no label, the sample is dropped


def test_stop_behind_first_fix_has_no_label():
    arrivals = arrival_times(np.array([0.0, 60.0]), np.array([900.0, 1200.0]), np.array([100.0]), tolerance_m=15)
    assert np.isnan(arrivals[0])
