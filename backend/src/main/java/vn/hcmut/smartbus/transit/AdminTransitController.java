package vn.hcmut.smartbus.transit;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminRouteDetail;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminRouteRow;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminStationRow;
import vn.hcmut.smartbus.transit.AdminTransitDtos.DirectionSchedulesForm;
import vn.hcmut.smartbus.transit.AdminTransitDtos.DirectionStopsForm;
import vn.hcmut.smartbus.transit.AdminTransitDtos.RouteForm;
import vn.hcmut.smartbus.transit.AdminTransitDtos.SavedId;
import vn.hcmut.smartbus.transit.AdminTransitDtos.ScheduleGenerateRequest;
import vn.hcmut.smartbus.transit.AdminTransitDtos.ScheduleGenerateResponse;
import vn.hcmut.smartbus.transit.AdminTransitDtos.StationForm;
import vn.hcmut.smartbus.transit.AdminTransitDtos.StationReferences;

/** UC-04 Quản lý dữ liệu xe buýt (Admin only, enforced by SecurityConfig). */
@RestController
@RequestMapping("/api/v1/admin")
public class AdminTransitController {

    private final TransitAdminService admin;

    public AdminTransitController(TransitAdminService admin) {
        this.admin = admin;
    }

    @GetMapping("/routes")
    public List<AdminRouteRow> routes(@RequestParam(defaultValue = "") String q) {
        return admin.listRoutes(q);
    }

    @GetMapping("/routes/{routeId}")
    public AdminRouteDetail route(@PathVariable long routeId) {
        return admin.routeForEdit(routeId);
    }

    @PostMapping("/routes")
    @ResponseStatus(HttpStatus.CREATED)
    public SavedId createRoute(@RequestBody RouteForm form) {
        return new SavedId(admin.createRoute(form));
    }

    @PutMapping("/routes/{routeId}")
    public SavedId updateRoute(@PathVariable long routeId, @RequestBody RouteForm form) {
        admin.updateRoute(routeId, form);
        return new SavedId(routeId);
    }

    @PostMapping("/routes/{routeId}/deactivate")
    public SavedId deactivateRoute(@PathVariable long routeId) {
        admin.setRouteActive(routeId, false);
        return new SavedId(routeId);
    }

    @PostMapping("/routes/{routeId}/activate")
    public SavedId activateRoute(@PathVariable long routeId) {
        admin.setRouteActive(routeId, true);
        return new SavedId(routeId);
    }

    @PutMapping("/routes/{routeId}/stops/{direction}")
    public SavedId updateRouteStops(@PathVariable long routeId, @PathVariable int direction,
            @RequestBody DirectionStopsForm form) {
        admin.updateRouteStops(routeId, direction, form.stops());
        return new SavedId(routeId);
    }

    @PutMapping("/routes/{routeId}/schedules/{direction}")
    public SavedId updateRouteSchedules(@PathVariable long routeId, @PathVariable int direction,
            @RequestBody DirectionSchedulesForm form) {
        admin.updateRouteSchedules(routeId, direction, form.departures());
        return new SavedId(routeId);
    }

    @PostMapping("/routes/{routeId}/stops/{direction}/{action:activate|deactivate}")
    public SavedId setRouteStopsActive(@PathVariable long routeId, @PathVariable int direction,
            @PathVariable String action) {
        admin.setDirectionPartActive(routeId, direction, RouteDirectionStates.Part.STOPS, "activate".equals(action));
        return new SavedId(routeId);
    }

    @PostMapping("/routes/{routeId}/schedules/{direction}/{action:activate|deactivate}")
    public SavedId setRouteScheduleActive(@PathVariable long routeId, @PathVariable int direction,
            @PathVariable String action) {
        admin.setDirectionPartActive(routeId, direction, RouteDirectionStates.Part.SCHEDULE,
                "activate".equals(action));
        return new SavedId(routeId);
    }

    @PostMapping("/routes/{routeId}/schedules/generate")
    public ScheduleGenerateResponse generateSchedules(@PathVariable long routeId,
            @RequestBody ScheduleGenerateRequest request) {
        return new ScheduleGenerateResponse(
                admin.generateSchedules(request.firstTime(), request.lastTime(), request.headwayMinutes()));
    }

    @GetMapping("/stations")
    public List<AdminStationRow> stations(@RequestParam(defaultValue = "") String q) {
        return admin.listStations(q);
    }

    @GetMapping("/stations/{stationId}")
    public AdminStationRow station(@PathVariable long stationId) {
        return admin.stationForEdit(stationId);
    }

    @PostMapping("/stations")
    @ResponseStatus(HttpStatus.CREATED)
    public SavedId createStation(@RequestBody StationForm form) {
        return new SavedId(admin.createStation(form));
    }

    @PutMapping("/stations/{stationId}")
    public SavedId updateStation(@PathVariable long stationId, @RequestBody StationForm form) {
        admin.updateStation(stationId, form);
        return new SavedId(stationId);
    }

    @GetMapping("/stations/{stationId}/references")
    public StationReferences stationReferences(@PathVariable long stationId) {
        return admin.stationReferences(stationId);
    }

    @PostMapping("/stations/{stationId}/deactivate")
    public SavedId deactivateStation(@PathVariable long stationId) {
        admin.setStationActive(stationId, false);
        return new SavedId(stationId);
    }

    @PostMapping("/stations/{stationId}/activate")
    public SavedId activateStation(@PathVariable long stationId) {
        admin.setStationActive(stationId, true);
        return new SavedId(stationId);
    }
}
