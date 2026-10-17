package vn.hcmut.smartbus.config;

import java.time.Clock;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;

import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableCaching
public class PlatformConfig {

    public static final String ROUTE_DETAIL_CACHE = "route-detail";
    public static final String STATION_DETAIL_CACHE = "station-detail";
    public static final String STATION_MARKERS_CACHE = "station-markers";

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    @Bean
    OpenAPI smartBusOpenApi() {
        return new OpenAPI()
                .info(new Info().title("Smart Bus App API").version("v1")
                        .description("Tra cứu tuyến, trạm, dự đoán thời gian xe đến; quản trị dữ liệu và mô hình."))
                .components(new Components().addSecuritySchemes("bearer",
                        new SecurityScheme().type(SecurityScheme.Type.HTTP).scheme("bearer").bearerFormat("JWT")))
                .addSecurityItem(new SecurityRequirement().addList("bearer"));
    }
}
