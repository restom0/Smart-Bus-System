package vn.hcmut.smartbus.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.config.AppProperties;

/** Creates the first Admin and Data Scientist accounts from environment variables; never stores defaults. */
@Component
public class AccountBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AccountBootstrap.class);

    private final UserAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;
    private final AppProperties properties;

    public AccountBootstrap(UserAccountRepository accounts, PasswordEncoder passwordEncoder, AppProperties properties) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.properties = properties;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        AppProperties.Bootstrap bootstrap = properties.bootstrap();
        create(bootstrap.adminUsername(), bootstrap.adminPassword(), "Quản trị viên", Role.ADMIN);
        create(bootstrap.scientistUsername(), bootstrap.scientistPassword(), "Nhà khoa học dữ liệu",
                Role.DATA_SCIENTIST);
    }

    private void create(String username, String password, String displayName, Role role) {
        if (username == null || username.isBlank() || password == null || password.isBlank()
                || accounts.existsByUsername(username)) {
            return;
        }
        accounts.save(new UserAccount(username, passwordEncoder.encode(password), displayName, role));
        log.info("Created {} account '{}'", role, username);
    }
}
