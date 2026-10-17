package vn.hcmut.smartbus.model;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * ONNX bytes and training trip ids, kept in Postgres so model files survive redeploys on hosts with an
 * ephemeral disk (Render free tier).
 */
@Repository
public class ModelArtifactStore {

    private final JdbcTemplate jdbc;

    public ModelArtifactStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void save(long modelId, byte[] onnx) {
        jdbc.update("insert into model_artifact (model_version_id, onnx) values (?, ?)", modelId, onnx);
    }

    public byte[] load(long modelId) {
        return jdbc.queryForObject("select onnx from model_artifact where model_version_id = ?",
                (rs, row) -> rs.getBytes(1), modelId);
    }

    public void saveTrainingTrips(long modelId, Collection<String> tripIds) {
        List<Object[]> rows = new ArrayList<>(tripIds.size());
        tripIds.forEach(trip -> rows.add(new Object[] {modelId, trip}));
        jdbc.batchUpdate("insert into model_training_trip (model_version_id, trip_id) values (?, ?) on conflict do nothing",
                rows);
    }

    public int countTrainingTrips(long modelId) {
        Integer count = jdbc.queryForObject("select count(*) from model_training_trip where model_version_id = ?",
                Integer.class, modelId);
        return count == null ? 0 : count;
    }

    /** Trips of the test set that the model saw in train or validation (UC-08 2a). */
    public int countTrainingOverlap(long modelId, long testSetId) {
        Integer count = jdbc.queryForObject("""
                select count(*) from model_training_trip m
                join test_set_trip t on t.trip_id = m.trip_id
                where m.model_version_id = ? and t.test_set_id = ?""", Integer.class, modelId, testSetId);
        return count == null ? 0 : count;
    }

    /** Distinct trip ids among {@code tripIds} that any uploaded model used for training (FR-14). */
    public List<String> trainingTripsAmong(Collection<String> tripIds) {
        if (tripIds.isEmpty()) {
            return List.of();
        }
        return jdbc.query(connection -> {
            var statement = connection.prepareStatement(
                    "select distinct trip_id from model_training_trip where trip_id = any (?) order by trip_id limit 20");
            statement.setArray(1, connection.createArrayOf("varchar", tripIds.toArray()));
            return statement;
        }, (rs, row) -> rs.getString(1));
    }
}
