import { registerSW } from "virtual:pwa-register";
import { mount } from "./ui";
import "./styles.css";

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app");
mount(root);

registerSW({ immediate: true });
