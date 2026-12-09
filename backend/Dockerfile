# syntax=docker/dockerfile:1
# Spring Boot API. Build: docker build -t smart-bus-backend backend
FROM eclipse-temurin:25-jdk AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
# Windows checkouts (core.autocrlf) give mvnw CRLF endings, which /bin/sh cannot run.
RUN sed -i 's/\r$//' mvnw && chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src src
RUN ./mvnw -B -q -DskipTests package \
    && cp target/smart-bus-backend.jar application.jar \
    && java -Djarmode=tools -jar application.jar extract --layers --destination extracted

# glibc base (not Alpine): ONNX Runtime ships glibc native libraries.
FROM eclipse-temurin:25-jre
RUN useradd --system --uid 10001 --home-dir /app smartbus
WORKDIR /app
COPY --from=build /src/extracted/dependencies/ ./
COPY --from=build /src/extracted/spring-boot-loader/ ./
COPY --from=build /src/extracted/snapshot-dependencies/ ./
COPY --from=build /src/extracted/application/ ./
USER smartbus
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
EXPOSE 8080
ENTRYPOINT ["java", "--enable-native-access=ALL-UNNAMED", "-jar", "application.jar"]
