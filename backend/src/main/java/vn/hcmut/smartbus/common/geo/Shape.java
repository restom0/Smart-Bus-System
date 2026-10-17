package vn.hcmut.smartbus.common.geo;

import java.util.List;

/**
 * A route direction as a polyline with cumulative distances, used to place a GPS fix on the route
 * ("how far along") — the same projection the training pipeline uses to build labels.
 */
public final class Shape {

    private final List<LatLng> points;
    private final double[] cumulative;

    public Shape(List<LatLng> points) {
        this.points = List.copyOf(points);
        this.cumulative = new double[this.points.size()];
        for (int i = 1; i < this.points.size(); i++) {
            LatLng a = this.points.get(i - 1);
            LatLng b = this.points.get(i);
            cumulative[i] = cumulative[i - 1] + GeoMath.haversineM(a.lat(), a.lng(), b.lat(), b.lng());
        }
    }

    public List<LatLng> points() {
        return points;
    }

    public double lengthM() {
        return cumulative.length == 0 ? 0 : cumulative[cumulative.length - 1];
    }

    /** Distance along the polyline at vertex {@code index}. */
    public double distanceAtVertex(int index) {
        return cumulative[index];
    }

    /**
     * Like {@link #project} but only considers the polyline between {@code fromM} and {@code toM}, so a fix is
     * not snapped to an earlier part of a route that passes the same street twice.
     */
    public Projection projectWithin(double lat, double lng, double fromM, double toM) {
        Projection best = null;
        double cosLat = Math.cos(Math.toRadians(lat));
        for (int i = 1; i < points.size(); i++) {
            if (cumulative[i] < fromM || cumulative[i - 1] > toM) {
                continue;
            }
            Projection candidate = projectOnSegment(lat, lng, cosLat, i);
            if (best == null || candidate.offsetM() < best.offsetM()) {
                best = candidate;
            }
        }
        return best == null ? project(lat, lng) : best;
    }

    private Projection projectOnSegment(double lat, double lng, double cosLat, int i) {
        LatLng a = points.get(i - 1);
        LatLng b = points.get(i);
        double ax = a.lng() * cosLat;
        double ay = a.lat();
        double dx = b.lng() * cosLat - ax;
        double dy = b.lat() - ay;
        double px = lng * cosLat - ax;
        double py = lat - ay;
        double lengthSq = dx * dx + dy * dy;
        double t = lengthSq == 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSq));
        double offset = GeoMath.haversineM(lat, lng, ay + t * dy, (ax + t * dx) / cosLat);
        return new Projection(cumulative[i - 1] + t * (cumulative[i] - cumulative[i - 1]), offset);
    }

    /** Closest point on the polyline; {@code offsetM} is the perpendicular distance from the fix. */
    public Projection project(double lat, double lng) {
        if (points.size() == 1) {
            LatLng only = points.getFirst();
            return new Projection(0, GeoMath.haversineM(lat, lng, only.lat(), only.lng()));
        }
        double cosLat = Math.cos(Math.toRadians(lat));
        Projection best = null;
        for (int i = 1; i < points.size(); i++) {
            Projection candidate = projectOnSegment(lat, lng, cosLat, i);
            if (best == null || candidate.offsetM() < best.offsetM()) {
                best = candidate;
            }
        }
        return best;
    }

    /** Point at a distance along the polyline (clamped to its ends). */
    public LatLng pointAt(double distanceM) {
        if (points.size() == 1 || distanceM <= 0) {
            return points.getFirst();
        }
        for (int i = 1; i < points.size(); i++) {
            if (cumulative[i] >= distanceM) {
                double segment = cumulative[i] - cumulative[i - 1];
                double t = segment == 0 ? 0 : (distanceM - cumulative[i - 1]) / segment;
                LatLng a = points.get(i - 1);
                LatLng b = points.get(i);
                return new LatLng(a.lat() + t * (b.lat() - a.lat()), a.lng() + t * (b.lng() - a.lng()));
            }
        }
        return points.getLast();
    }

    public record Projection(double distanceAlongM, double offsetM) {
    }
}
