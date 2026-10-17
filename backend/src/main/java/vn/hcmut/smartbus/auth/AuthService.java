package vn.hcmut.smartbus.auth;

import java.time.Clock;
import java.time.Instant;
import java.util.List;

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

    private final UserAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;
    private final JwtEncoder jwtEncoder;
    private final AppProperties properties;
    private final Clock clock;

    public AuthService(UserAccountRepository accounts, PasswordEncoder passwordEncoder, JwtEncoder jwtEncoder,
            AppProperties properties, Clock clock) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.jwtEncoder = jwtEncoder;
        this.properties = properties;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public AuthDtos.TokenResponse login(String username, String password) {
        UserAccount account = accounts.findByUsername(username.trim())
                .filter(UserAccount::isEnabled)
                .filter(found -> passwordEncoder.matches(password, found.getPasswordHash()))
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS",
                        "Tên đăng nhập hoặc mật khẩu không đúng", List.of()));
        Instant now = clock.instant();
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
                .map(AuthDtos.CurrentUser::of)
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHENTICATED",
                        "Phiên đăng nhập không còn hiệu lực", List.of()));
    }
}
