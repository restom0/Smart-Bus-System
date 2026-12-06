package vn.hcmut.smartbus.auth;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.config.AppProperties;

@Service
public class AuthService {

    static final String ROLES_CLAIM = "roles";
    static final String NAME_CLAIM = "name";
    private static final int MAX_FAILED_ATTEMPTS = 10;
    private static final Duration LOCKOUT_WINDOW = Duration.ofMinutes(1);
    private static final int MAX_TRACKED_KEYS = 4_096;

    private final UserAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;
    private final JwtEncoder jwtEncoder;
    private final AppProperties properties;
    private final Clock clock;
    private final String dummyPasswordHash;
    private final Map<String, FailureBucket> failures = new ConcurrentHashMap<>();

    public AuthService(UserAccountRepository accounts, PasswordEncoder passwordEncoder, JwtEncoder jwtEncoder,
            AppProperties properties, Clock clock) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.jwtEncoder = jwtEncoder;
        this.properties = properties;
        this.clock = clock;
        this.dummyPasswordHash = passwordEncoder.encode("smartbus-timing-equalizer-placeholder");
    }

    @Transactional(readOnly = true)
    public AuthDtos.TokenResponse login(String username, String password) {
        String normalized = username.trim();
        String rateKey = normalized.toLowerCase(Locale.ROOT);
        Instant now = clock.instant();
        checkRateLimit(rateKey, now);

        Optional<UserAccount> candidate = accounts.findByUsername(normalized);
        UserAccount account = null;
        if (candidate.isPresent() && candidate.get().isEnabled()) {
            if (passwordEncoder.matches(password, candidate.get().getPasswordHash())) {
                account = candidate.get();
            }
        } else {
            // Equalize response timing when the username does not exist or is disabled.
            passwordEncoder.matches(password, dummyPasswordHash);
        }
        if (account == null) {
            recordFailure(rateKey, now);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS",
                    "Tên đăng nhập hoặc mật khẩu không đúng", List.of());
        }
        failures.remove(rateKey);
        Instant expiresAt = now.plus(properties.jwt().ttl());
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer("smart-bus-app")
                .subject(account.getUsername())
                .issuedAt(now)
                .expiresAt(expiresAt)
                .claim(ROLES_CLAIM, List.of(account.getRole().name()))
                .claim(NAME_CLAIM, account.getDisplayName())
                .build();
        String token = jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
                .getTokenValue();
        return new AuthDtos.TokenResponse(token, expiresAt, AuthDtos.CurrentUser.of(account));
    }

    @Transactional(readOnly = true)
    public AuthDtos.CurrentUser currentUser(String username) {
        return accounts.findByUsername(username)
                .filter(UserAccount::isEnabled)
                .map(AuthDtos.CurrentUser::of)
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED",
                        "Phiên đăng nhập không còn hiệu lực", List.of()));
    }

    private void checkRateLimit(String key, Instant now) {
        FailureBucket bucket = failures.get(key);
        if (bucket != null && now.isBefore(bucket.expiresAt()) && bucket.count() >= MAX_FAILED_ATTEMPTS) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED",
                    "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 1 phút", List.of());
        }
    }

    private void recordFailure(String key, Instant now) {
        if (failures.size() > MAX_TRACKED_KEYS) {
            failures.entrySet().removeIf(entry -> !now.isBefore(entry.getValue().expiresAt()));
        }
        failures.compute(key, (k, prev) -> {
            if (prev == null || !now.isBefore(prev.expiresAt())) {
                return new FailureBucket(1, now.plus(LOCKOUT_WINDOW));
            }
            return new FailureBucket(prev.count() + 1, prev.expiresAt());
        });
    }

    private record FailureBucket(int count, Instant expiresAt) {
    }
}
