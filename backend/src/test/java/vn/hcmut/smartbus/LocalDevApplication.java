package vn.hcmut.smartbus;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;

import org.springframework.boot.SpringApplication;

/**
 * Runs the backend without Docker: embedded PostgreSQL (migrated and seeded by Flyway on start), in-memory caches
 * and vehicle positions, and simulated buses. Start it with {@code ./mvnw spring-boot:test-run}; settings are in
 * {@code src/test/resources/application-local.yml}. The database is recreated on every start.
 */
public final class LocalDevApplication {

    private LocalDevApplication() {
    }

    public static void main(String[] args) throws IOException {
        // A free port each run, so a database left behind by a killed run never blocks the next start.
        EmbeddedPostgres.Builder builder = EmbeddedPostgres.builder();
        Integer port = Integer.getInteger("smartbus.local-db-port");
        if (port != null) {
            builder.setPort(port);
        }
        EmbeddedPostgres postgres = builder.start();
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            try {
                postgres.close();
            } catch (IOException ignored) {
                // the process is exiting anyway
            }
        }));
        List<String> arguments = new ArrayList<>(List.of(
                "--spring.profiles.active=local",
                "--spring.datasource.url=" + postgres.getJdbcUrl("postgres", "postgres"),
                "--spring.datasource.username=postgres",
                "--spring.datasource.password=postgres"));
        arguments.addAll(List.of(args));
        SpringApplication.from(SmartBusApplication::main).run(arguments.toArray(String[]::new));
    }
}
