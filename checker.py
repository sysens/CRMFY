import subprocess
import time
import requests

# ====== SOZLAMALAR ======
IP = "185.157.46.149"
CHECK_INTERVAL = 180  # 3 daqiqa

BOT_TOKEN = "8654652936:AAGGfXmLppZSlXeb3Yz4Fk1s60U-6VbqXk0"
CHAT_ID = "352986914"

# ========================

def send_telegram(message):
    url = f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage"
    data = {
        "chat_id": CHAT_ID,
        "text": message
    }
    requests.post(url, data=data)

def ping_ip():
    try:
        result = subprocess.run(
            ["ping", "-c", "1", IP],
            stdout=subprocess.DEVNULL
        )
        return result.returncode == 0
    except:
        return False

while True:
    if ping_ip():
        send_telegram(f"✅ Server {IP} ga ulanish BOR")
    else:
        print("Ulanish yo'q")

    time.sleep(CHECK_INTERVAL)