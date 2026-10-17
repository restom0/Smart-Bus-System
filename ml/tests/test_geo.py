import numpy as np

from smartbus_ml.geo import Shape, decode_polyline, haversine_m


def test_haversine_one_degree_latitude():
    assert abs(haversine_m(10.0, 106.0, 11.0, 106.0) - 111_195) < 50


def test_decode_polyline_reference_example():
    # Example from the Google polyline documentation.
    points = decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
    assert np.allclose(points, [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)])


def test_projection_measures_distance_along_the_line():
    shape = Shape([(10.75, 106.65), (10.75, 106.66), (10.76, 106.66)])
    along, offset = shape.project(np.array([10.7501, 10.755]), np.array([106.655, 106.6601]))
    first_leg = haversine_m(10.75, 106.65, 10.75, 106.66)
    assert abs(along[0] - first_leg / 2) < 2
    assert offset[0] < 15
    assert along[1] > first_leg
    assert shape.point_at(0) == (10.75, 106.65)


def test_project_within_ignores_an_earlier_pass_over_the_same_street():
    # Out along a street and back on it: the fix sits on both legs; the window decides which one.
    shape = Shape([(10.75, 106.65), (10.75, 106.66), (10.7501, 106.66), (10.7501, 106.65)])
    leg = haversine_m(10.75, 106.65, 10.75, 106.66)
    along_out, offset_out = shape.project_within(10.75005, 106.655, 0, leg)
    along_back, offset_back = shape.project_within(10.75005, 106.655, leg + 1, shape.length_m)
    assert abs(along_out - leg / 2) < 2 and offset_out < 10
    assert along_back > leg and offset_back < 10
    # nothing inside the window: whole-line projection, like Shape.projectWithin in the backend
    assert shape.project_within(10.75005, 106.655, 1e9, 2e9) == tuple(float(v[0]) for v in shape.project([10.75005], [106.655]))
