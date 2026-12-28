let uart = require("serial");
uart.setup("usart", 115200);
uart.write("\r\n");
delay(200);
uart.readAny(200);
uart.write("version\n");
let reply = uart.expect(["#version\r\n> ", "ESP-ROM:esp32s2", "ESP32-S2"], 3000);
uart.end();
if (reply === 0) {
    print("UART_PROMPT");
} else if (reply === 1 || reply === 2) {
    print("ESP32_S2_BANNER");
} else {
    print("NO_REPLY");
}