package vn.hcmut.smartbus.transit;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import vn.hcmut.smartbus.transit.TransitDtos.RouteDetail;
import vn.hcmut.smartbus.transit.TransitDtos.RouteSummary;
import vn.hcmut.smartbus.transit.TransitDtos.StationDetail;
import vn.hcmut.smartbus.transit.TransitDtos.StationMarker;
import vn.hcmut.smartbus.transit.TransitDtos.StationSummary;

/** UC-01, UC-02 public lookups (no login). */
@RestController
@RequestMapping("/api/v1")
public class TransitQueryController {

    private final TransitQueryService transit;

    public TransitQueryController(TransitQueryService transit) {
        this.transit = transit;
    }

    @GetMapping("/routes")
    public List<RouteSummary> searchRoutes(@RequestParam(defaultValue = "") String q) {
        return transit.searchRoutes(q);
    }

    @GetMapping("/routes/{routeId}")
    public RouteDetail route(@PathVariable long routeId) {
        return transit.routeDetail(routeId);
    }

    @GetMapping("/stations")
    public List<StationSummary> searchStations(@RequestParam(defaultValue = "") String q) {
        return transit.searchStations(q);
    }

    @GetMapping("/stations/markers")
    public List<StationMarker> stationMarkers() {
        return transit.stationMarkers();
    }

    @GetMapping("/stations/{stationId}")
    public StationDetail station(@PathVariable long stationId) {
        return transit.stationDetail(stationId);
    }
}
