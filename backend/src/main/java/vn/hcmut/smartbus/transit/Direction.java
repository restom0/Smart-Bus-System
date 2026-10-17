package vn.hcmut.smartbus.transit;

/** Route directions are stored as 0 (lượt đi, outbound) and 1 (lượt về, inbound). */
public final class Direction {

    public static final int OUTBOUND = 0;
    public static final int INBOUND = 1;

    private Direction() {
    }

    public static boolean isValid(int direction) {
        return direction == OUTBOUND || direction == INBOUND;
    }

    public static String label(int direction) {
        return direction == OUTBOUND ? "Lượt đi" : "Lượt về";
    }
}
