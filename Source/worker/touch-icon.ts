// The CodeOni mark as a home-screen icon: a 180x180 opaque PNG, square to the edges because the device
// rounds the corners itself. Kept as base64 because the Worker has no file storage of its own.
//
// To regenerate after the mark changes (favicon.ts):
// 1. Save the mark as an .svg file with width="180" height="180", and its tile <rect> changed to
//    width="128" height="128" with no x, y or rx.
// 2. Render it four times too large with headless Edge:
//    msedge --headless --force-device-scale-factor=4 --window-size=180,180 --screenshot=<out.png> <file url>
// 3. Scale that down to 180x180 (Lanczos), reduce it to 64 colours, save as an optimised PNG and
//    base64 it into PNG below.
import { imageHeaders } from './favicon';

const PNG = [
  'iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAMAAAAKE/YAAAAAwFBMVEX/lCT/kyT+kyT/kiT/kST+kST/kCT/jyT/jiT/',
  'jCT9jiT8jCT/iyT+iyT7iyT+iiT9iiT9iST8iiT8iST7iST3iiT2hyTogSPZeCPFbiOyZCKdWSGLTyF8SCFpPiBdOCBQ',
  'MSBBKR8zIh8oHB4gGB4aFR4ZFB4YFB4XFB4WFB4XEx4WEx4VEx4UEx4VEh4UEh4TEh4SER4RER4QEB4ODx4NDh4LDR4K',
  'DB4JDB4HDB4HCx4GCx4FCh4ECh4DCh4DCR4J4/B8AAAL30lEQVR42u2caXuqOheGQ7FOBaXiCA44wiYcrIJuqlj//796',
  'E20VZApTu/te+PFcZydPw8q9RgDrX/gDhehCdCG6EF2ILkQXogvRhehCdCG6EP1/JhrqOcmA+YlWTCMX1frWVPISLZ+n',
  '072WvWZtP52e5XxEyyepN9vlIXo360lxVJOLXn1IzwML5mEeqjV4kj5W2YtenicNMPyQ8xAtn4agMTkvsxa9+pi8cOXJ',
  'Uc1DtHKclLmXCfGJEIqWkWaWa892uZgH3M3aHPsyOclZipaP0gvLV/vLTT7I2yx7VZ59kY6r7EQr+1m3ynGlQT4HjY96',
  'UOK4ane2V7ISDc1Fv/LK8JTwruQjWjkIFM+8VvoLE2YjWl8bA7Qk0wZiPvDAbmsI2gzD04PNWs9EtPwh4hWR6NE5L9Ef',
  'I+q6hUiyBSC4hJNym8UrUqNTXqJPV9FMuzyx5fSioTHv1Tm8IE+P7bxs2h7RPN6Dq/fmBkwtWjniO8Lke9KKPaY/NwFC',
  '9MmAyHstlVvs53r52fR5dLk26NcqS0clnWh9I/crHPMpenjOlx4XA6n01SgXBqKP4PrcGMzpY142fbNBtA0YRlkhiPSv',
  '9c+DZrjywMgp3dKNQflrm2a9t9jqKUQ7D5pp1iJXS5xuLXrVJnN7olF3BxAfNOaRlE8SAPfTevO+TaUXEZiBiDiXfr0t',
  'lt9NxElA+74PT0/CL0+46Hfhmb8v9ppXmKfhIM8h+lmw1KSioTnrsux9MYZtTPNQjazjxbVNrTsztYSibxHB3T7E8yoP',
  'SouAd+7DU+NQ6oFwej67FmviyCDzGgI05+4HGukRQEQSxDGu1chCx3i/5eNBM81qOD9AqKm5DwBZG9eZ7jNOyHEu9/K4',
  'Dzvdw0SileNX6OU46tLA1DJ1MDgvKj1u0yqFQg+EukP3Pbya2zDbu4hjpUfNKAoOLQuFnrRIeZZjGpUYpSCiwlW5xXiP',
  'RggrC4XZtDWgves1XzrSxzI7zVLjpekVTYe6l9iiGa7WkU4ZqV5+SJ06592jRYeWOsOQZ7qcq0M1KhYqGXhGqKCiZs13',
  'i/LATIY8fdsv+63IoLLb6GCk5rVsWKN6zX+H8NA9lNO+5oHtmqGEha2mOmwoHxcCxTZ9N0huHqol0LzvmgzLU73JwZQT',
  'u3RN3tmTHs2z/usnv4j+yPtatloSZmdDhslO2TjPhHI1eHVKTOxcXKH5o9lxdFecn8wEh63vzothh+K4wMXTOJdJqcUE',
  '//ga1RPn8VVrxmzYo2p82NL0xFaSBkwcE/Zj+RrdGe9jWohijet0Lciav9KApAGThnLkWjNUNl/vx07Q9e28X+dDl73k',
  '/VqyJCAEH18uvTuz/sQ1jz/WrFsPPQwMD5hVuuW5LyWSwqzPupNS+LoRlQ+wjpUFuNdGBSwlg5JBXJOOquXdqo++MBV2',
  'yRICHdUMgl0AcuL9bfIKk28acC8E9RcGTJrLLnrBx8FH1ZRDRWu48BF0CRudqZU4aJKtaacRcBlZFpU9YPICpPoeyI82',
  'NU6TC6zO46CHiAtMSoqqqWpJAU8R1W3SNWAUWwy4jFxZSiUah6fPvC9JB9u3VGUb7W3rzcKv/Yt+VEEIRM4H+NkHV+3N',
  'dynrH+pu3vNLtSLiDpJGkWb6nAfbeJHs9JnLUao3PPe8hSsr65TdrXfJm+Jjj5VBarvyISrbqkRZNEkf8SCANt+MUx/0',
  'OhNVUf1OTz0Ibh/D8aiPeFTSd2zRVBRFVZs89/UkX8uoaRbjEurKxjoeTJ/8XUMNv/LrrU7YblYpujcz03dscSV2LPYq',
  'VJnhL0EwDu32MQ5aW9tLaSLND6bqW3y8BHxsi2fKoNITxyRZBSDJNGx7IQ37LQrF7jwXM7TTtsaoVymVu8Lcx1YvAR/H',
  't2o0xfaH0vJ4JKl/kwypaAp6wPZmNhK6NFWLF9rpbxsBVJstrgZ6M58qMQ74ahTdHYymm7O1URQtu8ErXZXXu/NfbCjC',
  '7j89zswMcnyYxmybRiNQHkn6fzsBG8X+tF/Lqp75BCSUoWmfFvJWi9UDqn7OA+CBAJ9OimYsF6ejCeMUI+JN9SJDMeKA',
  'Y62c7rWT1rNvR0/bbMmMIsX8dKywXzPm3Rob0UnRtX9r6BtnmffeemZzfelEQ1kOq/nqb5ojX8PmoV1sTJbhj4lW19b5',
  'bJuKHlajenV4f3wRNdW0z6e/a/VnRCuWIY2G45m9gSG9BN7RPEbeDm4P8/FwNN1ayg+IhtpJGlQpiuqKckB+i3veTWcl',
  '9KRAYyUiD0VVB5Ktwe8WLRv7Ub3U5Nt8DQwC7peTdzhmme6VrTwANfSPmqXK0ErcTEgoemUtBcBe7JVF6aJv/8zFO5yg',
  'WRBaKM69/CeeQ80Ea/WNojX5Y9q/xe9so+E7V+3iHRoWmRyXu2ntFuHyVH/6oWjfJVp9s8eNCu9MZHxK4G7eodKO9oaK',
  'P0/3VIWvdMb2m/o9ouXdRqSdXak2umIyCe9kZORtZ2+PFjc7+TtEy/Z8AFrO/Kv95Dfb5OGdgaxq+ORMCps8GMwSZMgg',
  'NunOUu+hUIsGYbxJvw/v8FzDQ2rfptEbLrHZB+KTrvLQleJ8p/+8vINo7GXxWOrgqwnYB+KTjnMXDpstMPYm0D68uxQk',
  'xm7Lwl2y+OwDiUl363HRQ59eg5d3l78Lvg/px75WfPaB5KS7GmW5OzlCEt5dDQjak0758e+Oyz6QnHTXdnN/5jeN5hff',
  'fcFn1qf4BxOJyT6QnHR4HIESVnuZJL67VwbkvYwa+e4/Pib7QHLSoZtfHx22Kll85zCzzWH04jGzOOwDiUl33cf/Avnx',
  'zpkeoxOgPSdAzj6QmHToic6PcnQ+e+Od47c8IlvjE7MPpCCdacoE+eydd87/wzSGpcTsIyhABpBubAe9gxzIO9fry6fk',
  '7IsUrZqBpNNj5LPevyyQfaaaVjQq9MYgXSTvXCYSwL55ZIEaRBVqF15zDiQdAe9cD9GXfVR/uU3Z3Tp5un0hpCPh3TqK',
  'fWhM4Jiqu4Xf5XgczQgmHSHvPOx7aBXVkT2lec8F9bYeOrZcQwwkHSnv3BHNVuw8bIH6W3/SiLYnzy13l088vy3f1qT1',
  'O3/eOX5osbPonu9qPUd1P0HE5I7npDviNjQeI+Kd08uYYsNz0u9pROvIPuus16aX67S8u3VtPTad+t0tdG7DePQg5l0I',
  'PcSTkpLTSy+nK2iod6Om5R3i9PYwqle9nF6k5PTVI/Jejyj7e8Q4vJP3K69HbGXgEf1jjyaOPWy/2IOcd7p8wrEHm0fs',
  'cc1nO94orzM5eaM8ct7BtT3ueqO8BoryYCbxtILj6cfYt1YaGh4vQ8w7RDpvLaGN42lZyyxzQUPlnE889sg+Ut7JPplL',
  'kwPCMrPM5Tq+PyTIEQl5F5QjjvZZ5oif2TgdxT4y3vmTrpR5Nn4tskSxj4x3gaTLvO4RUGH6ZF8c3gWSLo8KUwj7bEjO',
  'O3icBJBOzalq6s8+evgOSXkHrRSkS1yf9mEfqk9fQkkC3qFWwGOWHIN0yTsBXvbhTgDqfhLw7pK9cYlJl67n8sA+voRb',
  'AQS8Q5/xeLCuWKRL1d16ZB/qbiGbJOAdet3H3d2KR7rs+4gkvPu5PqKXfe0nNA5PwruvjwAlJF3K3riLfSxXm+6WJPEd',
  'GgFt3OZ445Mu/RQCZh//OYUg4PkCkvhOPYqfUwivbHzSZTDvgdj3Ne8hbxWy+A699P8171GPT7osJmvsy2QNesFvZUDS',
  'fBYastilLpM1p++frLnMMG2naIZpfthCzSTNZ+HGnqEZJsn4kRmmy7TY3xOaFkPz3DHqd7qCpsXO1k9Ni33O5WnXT6Hc',
  'a35R9Tv4o3N5zvvVd33dJ6/PeWUs+v5Josj63b/ygWHoMI+I+t2/IxpdxK86JduqTvfwN4jWkFHTF1fHoaLnQfkd359W',
  '97MeqHGtZhUImzf9l3w0W7HmQrdcqvRGxlZb/5YvfavmYY5eZ1naa+0XfZ4cKubhiF760Ne/6pvqGnpF6xskF1+vL0QX',
  'ogvRhehCdCG6EF2ILkQXogvRhehCdCG6EF2ILkQXogvROYr+H6j9opoAdjrkAAAAAElFTkSuQmCC',
].join('');

const BYTES = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0));

export function touchIcon(): Response {
  return new Response(BYTES, { headers: imageHeaders('image/png') });
}
