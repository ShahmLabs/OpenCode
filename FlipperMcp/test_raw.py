#!/usr/bin/env python3
"""Test the new raw access tools."""
import serial
import sys

def check_banner(port):
    banner = port.read_until(b">: ", 4096)
    if b"Firmware version:" not in banner or not banner.endswith(b">: "):
        print("No Flipper CLI banner")
        sys.exit(1)
    return banner.decode('ascii', errors='replace')

def cli(port, text):
    port.write(text.encode() + b"\r")
    response = port.read_until(b">: ", 2048)
    if not response.startswith(text.encode() + b"\r\n") or not response.endswith(b">: "):
        print(f"Unexpected CLI response for '{text}'")
        sys.exit(1)
    return response[len(text) + 2 : -3].strip().decode('ascii', errors='replace')

ports = ['COM3', 'COM6', 'COM7']
port = None
for p in ports:
    try:
        port = serial.Serial(p, 230400, timeout=3, write_timeout=3)
        check_banner(port)
        break
    except Exception:
        continue

if not port:
    print("No Flipper found on COM3/6/7")
    sys.exit(1)

try:
    banner = check_banner(port)
    print(f"Banner: {banner[:100]}...")
    
    # Test raw_command equivalent
    result = cli(port, "version")
    print(f"\nRaw command 'version':\n{result}\n")
    
    # List apps directory
    result = cli(port, "ls /ext/apps/GPIO/ESP32/")
    print(f"Apps in ESP32 dir:\n{result}\n")
    
    # Check Maurauder exists
    result = cli(port, "ls /ext/apps/GPIO/ESP32/marauder_gui.fap")
    print(f"Marauder exists: {bool(result)}")
finally:
    port.close()
