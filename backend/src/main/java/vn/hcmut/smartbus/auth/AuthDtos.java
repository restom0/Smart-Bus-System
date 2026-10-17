package vn.hcmut.smartbus.auth;

import java.time.Instant;

import jakarta.validation.constraints.NotBlank;

public final class AuthDtos {

    private AuthDtos() {
    }

    public record LoginRequest(
            @NotBlank(message = "Nhập tên đăng nhập") String username,
            @NotBlank(message = "Nhập mật khẩu") String password) {
    }

    public record TokenResponse(String accessToken, Instant expiresAt, CurrentUser user) {
    }

    public record CurrentUser(String username, String displayName, Role role) {
        static CurrentUser of(UserAccount account) {
            return new CurrentUser(account.getUsername(), account.getDisplayName(), account.getRole());
        }
    }
}
