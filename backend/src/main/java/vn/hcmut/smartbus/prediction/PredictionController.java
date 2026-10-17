package vn.hcmut.smartbus.prediction;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import vn.hcmut.smartbus.prediction.PredictionDtos.StationArrivals;
import vn.hcmut.smartbus.prediction.PredictionDtos.VehiclePredictions;

/** UC-03, reached from a route (UC-01) or a station (UC-02). Public. */
@RestController
@RequestMapping("/api/v1")
public class PredictionController {

    private final ArrivalPredictionService predictions;

    public PredictionController(ArrivalPredictionService predictions) {
        this.predictions = predictions;
    }

    @GetMapping("/vehicles/{plate}/predictions")
    public VehiclePredictions vehicle(@PathVariable String plate) {
        return predictions.forVehicle(plate);
    }

    @GetMapping("/stations/{stationId}/arrivals")
    public StationArrivals station(@PathVariable long stationId) {
        return predictions.forStation(stationId);
    }
}
